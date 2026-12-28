// Throwaway local API with invented data for simulator screenshots. Loopback only; never touches a real database.
// node server.cjs <backendDir> [port=5000]
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), zlib = require('node:zlib'), net = require('node:net'), dns = require('node:dns');
const { createRequire } = require('node:module');
const backendDir = path.resolve(process.argv[2] || ''), port = Number(process.argv[3] || 5000);
if (!fs.existsSync(path.join(backendDir, 'src/app.js'))) { console.error('Usage: node server.cjs <backendDir> [port]'); process.exit(2); }
const need = createRequire(path.join(backendDir, 'package.json'));
const src = p => need(path.join(backendDir, 'src', p));

// Start from a clean environment: nothing the machine has configured may reach the backend.
const cacheDir = process.env.MONGOMS_DOWNLOAD_DIR || path.join(backendDir, 'node_modules/.cache/mongodb-memory-server');
const given = !!process.env.QA_PASSWORD;
const password = process.env.QA_PASSWORD || `Qa1-${crypto.randomBytes(9).toString('base64url')}`;
const KEEP = /^(PATH|HOME|USER|USERPROFILE|TMP|TEMP|TMPDIR|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|HOMEDRIVE|HOMEPATH|LANG|LC_.*|APPDATA|LOCALAPPDATA|MONGOMS_.*)$/i;
for (const key of Object.keys(process.env)) if (!KEEP.test(key)) delete process.env[key];
const base = `http://localhost:${port}`, secret = () => crypto.randomBytes(32).toString('hex');
Object.assign(process.env, {
  NODE_ENV: 'test', PORT: String(port), JWT_SECRET: secret(), JWT_REFRESH_SECRET: secret(), PAYMENT_SIGNING_SECRET: secret(), PAYMENT_MODE: 'mock',
  PUSH_ENABLED: 'false', NOTIFICATION_WORKER_ENABLED: 'false', REDIS_ENABLED: 'false', ACTIV_N8N_ENABLED: 'false', LEGACY_UPLOADS_ORIGINS: 'none', EMAIL_ARCHIVE_COPY: 'off',
  FRONTEND_URL: base, BACKEND_URL: base, PUBLIC_API_URL: `${base}/api/v1`, PUBLIC_MEDIA_URL: base,
});
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'activ-qa-'));
process.chdir(work); // logs/ is written here and no .env can be picked up
need('dotenv').config = () => ({ parsed: {} });
if (!given) fs.writeFileSync(path.join(__dirname, 'password.txt'), password, { mode: 0o600 });

/** After mongod is up nothing in this process may leave the machine (database, mail, push, WhatsApp, n8n, gateway). */
function blockNetwork() {
  const local = h => !h || /^(localhost|127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/i.test(String(h));
  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (...args) {
    const first = Array.isArray(args[0]) ? args[0][0] : args[0];
    const host = first && typeof first === 'object' ? first.host : typeof args[1] === 'string' ? args[1] : '';
    if (local(host) || (first && first.path)) return connect.apply(this, args);
    console.error(`BLOCKED outgoing connection to ${host}`);
    process.nextTick(() => this.destroy(new Error('Outgoing network is disabled in the QA server')));
    return this;
  };
  const lookup = dns.lookup;
  dns.lookup = (host, opts, cb) => { if (typeof opts === 'function') { cb = opts; opts = {}; } return local(host) ? lookup(host, opts, cb) : process.nextTick(cb, Object.assign(new Error('blocked'), { code: 'ENOTFOUND' })); };
}

/** Plain generated pictures (a two-colour gradient with a disc); no files from anywhere. */
const crcTable = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = b => { let c = ~0 >>> 0; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (~c) >>> 0; };
const chunk = (type, data) => { const t = Buffer.concat([Buffer.from(type), data]), len = Buffer.alloc(4), sum = Buffer.alloc(4); len.writeUInt32BE(data.length); sum.writeUInt32BE(crc(t)); return Buffer.concat([len, t, sum]); };
const pictures = new Map();
function picture(name) {
  if (pictures.has(name)) return pictures.get(name);
  const square = /-sq/.test(name), w = square ? 320 : 960, h = square ? 320 : 540, hash = crypto.createHash('md5').update(name).digest();
  const a = [20 + hash[0] % 60, 50 + hash[1] % 80, 120 + hash[2] % 100], b = [120 + hash[3] % 130, 110 + hash[4] % 110, 60 + hash[5] % 150];
  const raw = Buffer.alloc((w * 3 + 1) * h), cx = w * 0.72, cy = h * 0.4, r = h * 0.24;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = (x / w + y / h) / 2, lift = (x - cx) ** 2 + (y - cy) ** 2 < r * r ? 35 : 0, i = y * (w * 3 + 1) + 1 + x * 3;
    for (let c = 0; c < 3; c++) raw[i + c] = Math.min(255, Math.round(a[c] + (b[c] - a[c]) * t) + lift);
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  pictures.set(name, png); return png;
}
const img = name => `/uploads/qa-${name}.png`;

let mongod, server;
async function main() {
  const { MongoMemoryServer } = need('mongodb-memory-server-core');
  mongod = await MongoMemoryServer.create({ binary: { downloadDir: cacheDir }, instance: { ip: '127.0.0.1' } });
  const uri = mongod.getUri();
  if (!/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(uri)) throw new Error('Refusing a database that is not on 127.0.0.1');
  process.env.MONGODB_URI = uri; process.env.MONGODB_TEST_URI = uri;
  blockNetwork();
  const mongoose = need('mongoose');
  await mongoose.connect(uri, { dbName: 'activ_system' });
  const app = src('app.js');
  src('config/dataLayout.js').assertAllModelsMapped();
  await seed(mongoose);
  const outer = need('express')();
  outer.get(/^\/uploads\/qa-([a-z0-9-]+)\.png$/, (req, res) => res.type('png').set('Cache-Control', 'public, max-age=600').send(picture(req.params[0])));
  outer.use(app);
  await new Promise((resolve, reject) => { server = outer.listen(port, '127.0.0.1', resolve).once('error', reject); });
  outer.listen(port, '::1').on('error', () => {}); // the simulator may resolve localhost to IPv6 first
  console.log(`READY ${base}/api/v1`);
}

async function seed(mongoose) {
  const M = p => src(`modules/${p}`), DAY = 864e5, now = Date.now(), ago = d => new Date(now - d * DAY);
  const at = (d, hourIst) => { const t = new Date(now + d * DAY); t.setUTCHours(hourIst - 6, 30, 0, 0); return t; }; // IST = UTC+5:30
  const Member = M('members/memberdetails.model'), Auth = M('auth/auth.model'), Order = M('payment/paymentorder.model'), Company = M('members/company.model'), Product = src('models/Product.js');
  const { annualExpiry, indiaDayKey } = M('members/membershipDates');
  await M('members/membershipplan.service').listAll(); // seeds the released price table
  const place = { state: 'Tamil Nadu', district: 'Coimbatore', block: 'Sulur' };
  if (!M('regions/geography').canonicalBlock(place.state, place.district, place.block)) throw new Error('Seed region is not in the geography table');
  const year = new Date().getFullYear();

  const adminHash = await M('common/passwordHash').hash(secret(), 4);
  for (const [file, over] of [['blockadmin', place], ['districtadmin', { state: place.state, district: place.district }], ['stateadmin', { state: place.state }]])
    await M(`admin/${file}.model`).create({ adminId: `${file[0].toUpperCase()}A0001`, email: `${file}@example.test`, passwordHash: adminHash, fullName: `QA ${file}`, phoneNumber: '9000000000', active: true, createdVia: 'super_admin_ui', ...over });

  async function person(p) {
    const _id = new mongoose.Types.ObjectId(), paid = !!p.plan, activated = paid ? ago(p.days) : undefined, approved = ago((p.days || 6) + 4);
    const plan = paid ? await M('members/membershipplan.service').getPlanForPayment(p.plan) : null;
    const common = { fullName: p.name, email: p.email, ...place, memberType: 'business', registrationType: 'business' };
    await Auth.create({ _id, email: p.email, password, isActive: true });
    const orderId = `ord_${crypto.randomBytes(16).toString('hex')}`, paymentId = `pay_qa${crypto.randomBytes(6).toString('hex')}`;
    await Member.create({ _id, userId: _id, ...common, phoneNumber: p.phone, whatsappNumber: p.phone, city: p.city, educationalQualification: 'Graduate', religion: 'Hindu', socialCategory: 'SC', gender: p.gender, role: 'member',
      profileCompleted: true, approvedAt: approved, approvedBlock: place.block, profilePhoto: img(`${p.key}-sq`), membershipStatus: paid ? 'active' : 'approved',
      ...(paid ? { membershipType: 'annual', membershipActivatedAt: activated, membershipExpiresAt: annualExpiry(activated), membershipNumber: `ACTIV-${p.code}-${indiaDayKey(activated)}-${p.seq}`, paymentId, lastPaymentDate: activated, paymentAmount: plan.amount } : {}) });
    await M('members/personalinfo1.model').create({ userId: _id, name: p.name, phoneNumber: p.phone, ...place, city: p.city, religion: 'Hindu', socialCategory: 'SC', gender: p.gender, isLocked: true });
    await M('members/businessinfo.model').create({ userId: _id, doingBusiness: true, registrationType: 'business', organizationName: p.business, constitutionType: 'Proprietorship', businessTypes: [p.type], businessActivities: p.activity,
      businessCommencementYear: String(year - p.years), numberOfEmployees: '24', memberOfOtherChamber: false, govtOrganizations: ['MSME'], isLocked: true, submittedAt: approved });
    await M('members/memberfinancialinfo.model').create({ memberId: _id, panNumber: 'AAAAA0000A', gstNumber: '33AAAAA0000A1Z5', udyamNumber: 'UDYAM-TN-00-0000000', filedITR: true, itrYears: 3, turnoverRange: '50 Lakhs - 1 Crore', govtSchemeBenefit: true, govtSchemes: ['MUDRA'], status: 'verified' });
    await M('members/memberdeclaration.model').create({ userId: _id, memberId: _id, sisterConcerns: 0, companyNames: [], agreeToDeclaration: true, status: 'approved', reviewedAt: approved });
    const review = { decision: 'approved', decidedAt: approved };
    const application = await M('applications/application.model').create({ userId: _id, ...common, phone: p.phone, role: 'member', status: 'Approved', blockApprovedAt: approved, districtApprovedAt: approved, stateApprovedAt: approved,
      approvedBy: { adminType: 'StateAdmin', approvedAt: approved }, reviews: { block: review, district: review, state: review },
      data: { personalDetails: { fullName: p.name, ...place, city: p.city }, businessInfo: { doingBusiness: true, organizationName: p.business, businessTypes: [p.type], businessCommencementYear: String(year - p.years) } } });
    await Member.collection.updateOne({ _id }, { $set: { createdAt: ago((p.days || 6) + 12) } });
    if (paid) await Order.create({ orderId, orderType: 'membership', memberId: _id, email: p.email, planId: plan.id, planName: plan.name, planAudience: plan.audience, amount: plan.amount, membershipType: 'annual', membershipCommencementYear: String(year - p.years),
      status: 'paid', provider: 'gateway', gatewayPaymentId: paymentId, paymentMethod: 'upi', paidAt: activated, applicationId: String(application._id), expiresAt: activated });
    const log = (activityType, entityType, description, when) => ({ memberId: _id, activityType, entityType, entityId: application._id, description, createdAt: when, updatedAt: when });
    await M('common/activity.model').insertMany([log('application_submitted', 'Application', 'Membership application submitted', ago((p.days || 6) + 11)), log('application_approved', 'Application', 'Membership application approved', approved),
      ...(paid ? [log('membership_activated', 'Payment', `${plan.name} membership activated`, activated)] : [])]);
    return _id;
  }
  async function shop(userId, p, products) {
    const company = await Company.create({ userId, businessName: p.business, email: p.email, description: p.about, businessType: p.type, mobileNumber: p.phone, area: p.city, location: `${p.city}, Coimbatore, Tamil Nadu`, banner: img(`${p.key}-shop`), logo: img(`${p.key}-logo-sq`),
      constitutionType: 'Proprietorship', businessActivities: p.activity, productCategories: [{ code: '', description: p.activity, industryType: p.type }], numberOfEmployees: '24', govtRegistrations: ['MSME / Udyam'], status: 'active', isActive: true });
    const rows = await Product.create(products.map(([name, category, price, stock, minStock, description], i) => ({ userId: String(userId), companyId: company._id, name, category, price, stock, minStock, description, sku: `QA-${p.key.toUpperCase()}-${i + 1}`, imageUrl: img(`${p.key}-product-${i + 1}`), views: 41 - i * 12 })));
    return { company, rows };
  }

  const people = {
    a: { key: 'a', name: 'Kavitha Ramasubramanian', email: 'member.a@example.test', phone: '9000000001', gender: 'Female', city: 'Sulur', plan: 'intermediate', code: 'INT', seq: '014', days: 96, years: 7, business: 'Vaigai Handloom Textiles and Home Furnishings', type: 'Manufacturing', activity: 'Handloom cotton bed linen, towels and table runners', about: 'We weave cotton bed linen, towels and table runners on forty handlooms in Sulur and supply hotels, hospitals and retail shops across South India.' },
    b: { key: 'b', name: 'Senthil Kumar Palanisamy', email: 'member.b@example.test', phone: '9000000002', gender: 'Male', city: 'Irugur', years: 2, business: 'Noyyal Fresh Foods', type: 'Trader', activity: 'Cold-pressed oils and millet snacks' },
    c: { key: 'c', name: 'Meenakshi Sundaram Velusamy', email: 'member.c@example.test', phone: '9000000003', gender: 'Male', city: 'Sulur', plan: 'ideal', code: 'IDL', seq: '006', days: 210, years: 14, business: 'Kongu Precision Engineering Works', type: 'Manufacturing', activity: 'CNC machined pump and motor parts', about: 'CNC machined parts for pump and motor makers, with an in-house testing laboratory.' },
    d: { key: 'd', name: 'Priya Dharshini Arumugam', email: 'member.d@example.test', phone: '9000000004', gender: 'Female', city: 'Kannampalayam', plan: 'basic', code: 'BEG', seq: '021', days: 34, years: 3, business: 'Green Leaf Packaging Solutions', type: 'Service Provider', activity: 'Compostable food packaging', about: 'Compostable plates, bowls and courier bags for caterers and small shops.' },
  };
  const id = {}; for (const k of 'abcd') id[k] = await person(people[k]);
  const mine = await shop(id.a, people.a, [
    ['Handloom Cotton Double Bedsheet with Two Pillow Covers', 'Home Textiles', 1850, 64, 20, 'Pure cotton, 90 x 108 inches, colour-fast natural dyes.'],
    ['Honeycomb Weave Bath Towel (Pack of 4)', 'Home Textiles', 960, 8, 15, 'Quick-drying honeycomb weave for hotels and homes.'],
    ['Festival Table Runner, Temple Border', 'Home Textiles', 540, 120, 25, 'Hand-woven runner with a traditional temple border.']]);
  const pump = await shop(id.c, people.c, [['Stainless Steel Pump Shaft, 32 mm', 'Machine Parts', 2400, 180, 40, 'Ground and polished SS 410 shaft.'], ['Bronze Bearing Bush Set', 'Machine Parts', 1275, 90, 20, 'Set of six bushes for monoblock pumps.']]);
  await shop(id.d, people.d, [['Areca Leaf Dinner Plate, 10 inch (Box of 100)', 'Packaging', 780, 300, 50, 'Naturally pressed areca leaf plates.'], ['Compostable Courier Bag, Medium', 'Packaging', 6, 5000, 500, 'Strong corn-starch courier bag.']]);
  await M('members/stockmovement.model').create({ userId: String(id.a), companyId: mine.company._id, productId: mine.rows[1]._id, productName: mine.rows[1].name, delta: -12, resultingStock: 8, reason: 'sale', note: 'Hotel order' });
  await M('members/trustedcompany.model').create({ userId: id.a, companyId: pump.company._id, note: 'Reliable supplier' });

  const { Conversation, Message, sortedPair, pairKeyOf } = M('messages/message.model');
  async function talk(other, lines, unread) {
    const last = lines[lines.length - 1], when = i => new Date(now - (lines.length - i) * 11 * 60000 - (unread ? 0 : DAY));
    const convo = await Conversation.create({ participants: sortedPair(id.a, other), pairKey: pairKeyOf(id.a, other), lastMessageAt: when(lines.length - 1), lastMessageText: last[1], lastMessageBy: last[0], unread: new Map(unread ? [[String(id.a), unread]] : []) });
    await Message.insertMany(lines.map(([senderId, body], i) => ({ conversationId: convo._id, senderId, body, readAt: i < lines.length - unread ? when(i) : null, createdAt: when(i), updatedAt: when(i) })));
    return convo;
  }
  await talk(id.d, [[id.d, 'Vanakkam Kavitha, I saw your towels in the ACTIV Network.'], [id.a, 'Thank you Priya. I can send you a sample pack this week.'], [id.d, 'That would help a lot. I will share my address.']], 0);
  const convo = await talk(id.c, [[id.c, 'Good morning. We need 200 cotton towels for our factory canteen and guest rooms before Pongal. Can you supply them?'], [id.a, 'Good morning Sir. Yes, we can deliver 200 honeycomb towels within ten days.'], [id.a, 'I will send the price list today.'], [id.c, 'Very good. Please include delivery to Sulur and the GST amount in the quotation.']], 1);

  const Event = M('events/event.model');
  const event = async (key, d, f) => {
    const doc = await Event.create({ startAt: at(d, 10), endAt: at(d, 16), status: 'published', channel: 'public', audience: 'all', registrationEnabled: d > 0, reminderOffsetsHours: [], contactName: 'ACTIV Events Desk', contactPhone: '9000000009', contactEmail: 'events@example.test', ...f });
    await Event.collection.updateOne({ _id: doc._id }, { $set: { bannerUrl: img(`event-${key}`), bannerAlt: f.title } });
    return doc;
  };
  const venue = { mode: 'offline', venue: 'Sulur Community Hall', venueAddress: '12 Market Road, Sulur, Coimbatore, Tamil Nadu 641402', state: 'Tamil Nadu', district: 'Coimbatore' };
  const online = { mode: 'online', onlinePlatform: 'Google Meet', onlineUrl: 'https://meet.example.test/activ-qa' };
  const agenda = [{ startTime: '10:00', endTime: '10:30', title: 'Welcome and introductions' }, { startTime: '10:30', endTime: '12:00', title: 'Panel: finding your first ten buyers', speaker: 'Lakshmi Narayanan' }, { startTime: '12:00', endTime: '13:00', title: 'Open questions and networking' }];
  const free = await event('export', 5, { ...online, title: 'Export Readiness Masterclass for Small Manufacturers: Documents, Pricing and First Buyers', category: 'Workshop', language: 'Tamil and English', capacity: 250, agenda, description: 'A practical online session on export documents, pricing and finding the first buyer. Bring your questions; every topic ends with an open discussion.', speakers: [{ name: 'Lakshmi Narayanan', role: 'Export Adviser', organization: 'Kovai Trade Centre', bio: 'Twenty years of helping small units export.' }] });
  const tamil = await event('tamil', 9, { ...venue, title: 'தமிழ்நாடு சிறு மற்றும் குறு தொழில் முனைவோர் வளர்ச்சி மாநாடு', category: 'Conference', language: 'Tamil', capacity: 400, agenda, description: 'தொழில் முனைவோருக்கான கடன் வசதி, அரசு திட்டங்கள் மற்றும் சந்தை வாய்ப்புகள் பற்றிய ஒரு நாள் மாநாடு.', targets: [{ state: 'Tamil Nadu', district: '', block: '' }], showOnOnboarding: true });
  await event('meet', 16, { ...venue, title: 'Coimbatore District Buyer and Seller Meet with Public Sector Procurement Officers', category: 'Business Meet', capacity: 120, registrationFee: 750, memberFee: 500, agenda, description: 'Meet procurement officers face to face. Lunch and a stall table are included in the fee.' });
  await event('finance', 27, { ...online, title: 'How to Read Your Balance Sheet before Applying for a Bank Loan', category: 'Webinar', capacity: 0, description: 'A one-hour session for owners who want to understand the numbers their bank will ask about.' });
  await event('expo', -20, { ...venue, title: 'South India Handloom and Handicrafts Members Exhibition', category: 'Exhibition', description: 'Two days of member stalls and live weaving demonstrations.' });
  await event('gst', -45, { ...online, title: 'GST Return Filing Clinic for Traders', category: 'Webinar', description: 'Common filing mistakes and how to correct them.' });

  // The real booking path, without the confirmation messages.
  const bookings = M('events/eventbooking.service'); bookings.announce = async () => {};
  const seat = e => bookings.createBooking(String(e._id), { name: people.a.name, email: people.a.email, phone: people.a.phone, noOfPersons: 1, participants: [], useBookerForFirstParticipant: true },
    { id: String(id.a), userId: String(id.a), email: people.a.email, fullName: people.a.name, phoneNumber: people.a.phone, ...place, isPaid: true, membershipStatus: 'active', role: 'member' }, { source: 'qa' });
  const booking = await seat(free); await seat(tamil); // online ticket, and a venue ticket (only venue tickets carry a QR pass)

  const Update = M('announcements/announcement.model');
  const update = (title, category, summary, d, over = {}) => Update.create({ title, category, summary, body: `${summary}\n\nPlease contact your district office if you need help with the forms. Members can also bring printed copies to the next block meeting.`, status: 'published', publishedAt: ago(d), bannerUrl: img(`update-${category}`), createdBy: 'office@example.test', ...over });
  await update('New Subsidy Window for Women-Led Manufacturing Units Opens on 5 January', 'scheme', 'Applications for machinery subsidy open next week. Keep your Udyam certificate and three quotations ready.', 0.2, { pinned: true });
  await update('மாவட்ட அளவிலான உறுப்பினர் கூட்டம்: தேதி மற்றும் இடம் அறிவிப்பு', 'notice', 'கோயம்புத்தூர் மாவட்ட உறுப்பினர் கூட்டம் அடுத்த மாதம் நடைபெறும்.', 3, { targets: [{ state: 'Tamil Nadu', district: 'Coimbatore', block: '' }] });
  await update('Sulur Member Wins State Award for Energy Saving in Textile Units', 'achievement', 'A member unit reduced its power use by a third with simple changes on the shop floor.', 11);

  const Notice = M('notifications/notification.model');
  await Notice.insertMany([['Booking confirmed', `Your seat for ${free.title} is confirmed.`, 'success', { type: 'event', bookingRef: booking.bookingRef, eventId: String(free._id) }, false, 0.1], ['New message', 'Meenakshi Sundaram Velusamy sent you a message.', 'info', { type: 'message', conversationId: String(convo._id) }, false, 0.02], ['Membership active', 'Your Professional membership is active for one year.', 'success', { type: 'membership' }, true, 96]]
    .map(([title, message, type, data, isRead, d]) => ({ user: id.a, title, message, type, data, isRead, push: { status: 'skipped' }, createdAt: ago(d), updatedAt: ago(d) })));
  await Notice.create({ user: id.b, title: 'Application approved', message: 'Your application is approved. Choose your membership plan to activate it.', type: 'success', data: { type: 'membership' }, push: { status: 'skipped' } });

  const cms = M('cms/cms.models'), media = (name, alt) => ({ url: img(name), type: 'image', alt });
  for (const [slug, title, category, d] of [['cluster', 'ACTIV Signs Agreement to Open a Shared Testing Laboratory for Textile Units in Coimbatore', 'Announcements', 2], ['finance', 'Two Hundred First-Time Borrowers Receive Working Capital after District Loan Camp', 'Finance', 8], ['skills', 'Apprenticeship Programme Places Sixty Young Technicians with Member Companies', 'Skills', 19]])
    await cms.NewsArticle.create({ slug, title, category, summary: 'Members across the district will benefit from the new programme, which starts next month.', body: 'The programme was announced at the district meeting. Member companies can register their interest with the district office until the end of the month.', image: media(`news-${slug}`, title), publishedAt: ago(d), location: 'Coimbatore', state: 'Tamil Nadu', featured: d === 2, status: 'published' });
  for (const [i, title] of ['Annual Conclave: Opening Ceremony and Lamp Lighting', 'Members at the Handloom Exhibition', 'Block Meeting in Sulur', 'Young Entrepreneurs Workshop'].entries())
    await cms.GalleryItem.create({ media: media(`gallery-${i + 1}`, title), title, caption: title, category: 'Events', state: 'Tamil Nadu', region: 'south', location: 'Coimbatore', eventDate: '12 November', description: 'Photographs from the programme.', photos: [media(`gallery-${i + 1}-more`, title)], sortOrder: i, visible: true });
  for (const [regionKey, regionName, stateName, slug] of [['south', 'South', 'Tamil Nadu', 'tamil-nadu'], ['west', 'West', 'Maharashtra', 'maharashtra'], ['north', 'North', 'Punjab', 'punjab']]) {
    await cms.RegionPage.create({ regionKey, regionName, shortDescription: `ACTIV members across the ${regionName} zone.`, status: 'published' });
    await cms.StatePage.create({ stateName, slug, regionKey, shortDescription: `ACTIV in ${stateName}.`, status: 'published' });
  }
  await cms.ContactSettings.create({ heading: 'Contact ACTIV', phone: '9000000009', email: 'help@example.test', addressLines: ['12 Market Road', 'Coimbatore 641402'], workingHours: ['Monday to Saturday, 10 am to 6 pm'] }).catch(e => { if (e.code !== 11000) throw e; });
  await Notice.db.collection('content_broadcasts').deleteMany({});
}

let stopping = false;
async function stop(code = 0) {
  if (stopping) return; stopping = true;
  server?.close(); await need('mongoose').disconnect().catch(() => {}); await mongod?.stop().catch(() => {});
  process.chdir(os.tmpdir()); try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* log file still open on Windows */ }
  process.exit(code);
}
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => stop());
if (process.send) process.on('message', m => { if (m === 'stop') stop(); });
main().catch(e => { console.error('QA SERVER FAILED', e); stop(1); });
