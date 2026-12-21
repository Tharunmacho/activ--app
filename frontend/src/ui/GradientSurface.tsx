import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import LinearGradient, { type LinearGradientProps } from 'react-native-linear-gradient';

/** On iOS, let Yoga lay out the children on a normal View. The legacy gradient
 * native view acts only as a background, so padding is applied once. */
export default function GradientSurface(props: LinearGradientProps) {
  if (Platform.OS !== 'ios' || props.children == null) {
    return <LinearGradient {...props} />;
  }
  const { colors, start, end, locations, useAngle, angleCenter, angle, children, style, ...viewProps } = props;
  const { borderRadius, borderTopLeftRadius, borderTopRightRadius, borderBottomLeftRadius, borderBottomRightRadius } = StyleSheet.flatten(style) || {};
  return (
    <View {...viewProps} style={style}>
      <LinearGradient pointerEvents="none" accessible={false} colors={colors} start={start} end={end}
        locations={locations} useAngle={useAngle} angleCenter={angleCenter} angle={angle}
        style={[StyleSheet.absoluteFill, { borderRadius, borderTopLeftRadius, borderTopRightRadius, borderBottomLeftRadius, borderBottomRightRadius }]} />
      {children}
    </View>
  );
}
