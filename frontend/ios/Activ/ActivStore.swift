import Foundation
import React
import StoreKit
import UIKit

/// StoreKit 2 for `src/services/appStorePay.ts`. A purchase is only finished once
/// ACTIV's server has accepted its signed transaction, so none can be lost.
@objc(ActivStore)
final class ActivStore: NSObject {
  @objc static func requiresMainQueueSetup() -> Bool { false }

  @objc(product:resolver:rejecter:)
  func product(_ id: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    Task {
      do {
        guard let product = try await Product.products(for: [id]).first else { resolve(nil); return }
        resolve(["id": product.id, "displayPrice": product.displayPrice])
      } catch { reject("STORE_UNAVAILABLE", "The App Store could not be reached. Please try again.", error) }
    }
  }

  @objc(purchase:token:resolver:rejecter:)
  func purchase(_ id: String, token: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    Task { @MainActor in
      do {
        guard let account = UUID(uuidString: token), let product = try await Product.products(for: [id]).first else {
          reject("PRODUCT_UNAVAILABLE", "This plan is not available in the App Store.", nil)
          return
        }
        let options: Set<Product.PurchaseOption> = [.appAccountToken(account)]
        let result: Product.PurchaseResult
        let scene = UIApplication.shared.connectedScenes.first { $0.activationState == .foregroundActive }
        if #available(iOS 17.0, *), let scene {
          result = try await product.purchase(confirmIn: scene, options: options)
        } else {
          result = try await product.purchase(options: options)
        }
        switch result {
        case .success(let signed): resolve(["status": "purchased", "transaction": Self.describe(signed)])
        case .pending: resolve(["status": "pending"])
        case .userCancelled: resolve(["status": "cancelled"])
        @unknown default: resolve(["status": "pending"])
        }
      } catch { reject("PURCHASE_FAILED", "The App Store payment did not go through. Please try again.", error) }
    }
  }

  @objc(unfinished:rejecter:)
  func unfinished(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    Task {
      var found: [[String: String]] = []
      for await signed in Transaction.unfinished { found.append(Self.describe(signed)) }
      resolve(found)
    }
  }

  @objc(finish:resolver:rejecter:)
  func finish(_ id: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    Task {
      for await signed in Transaction.unfinished where String(signed.unsafePayloadValue.id) == id {
        await signed.unsafePayloadValue.finish()
      }
      resolve(true)
    }
  }

  /// The server checks the signature; the app never decides that a payment is genuine.
  private static func describe(_ signed: VerificationResult<Transaction>) -> [String: String] {
    ["id": String(signed.unsafePayloadValue.id), "signed": signed.jwsRepresentation]
  }
}
