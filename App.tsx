/**
 * iOS 26.5 + RN 0.85.3 Fabric — RCTGetBorderImage CG-raster OOM reproducer.
 *
 * Reproduces a runaway CG raster cache allocation observed on iPhone 17 Pro
 * Max running iOS 26.5 (23F77) with Release builds of any React Native 0.85.3
 * + New Architecture app. The same source compiled into a Release binary
 * boots cleanly on iOS 26.4.1; only the 26.5 upgrade reproduces the crash.
 *
 * Symptoms:
 *   - Hermes aborts with `LLVM ERROR: OOM` during JS bundle eval.
 *   - .ips main thread shows RCTGetBorderImage → UIGraphicsImageRenderer
 *     called from RCTMountingManager.performTransaction.
 *   - .ips vmSummary reports thousands of CG raster regions (~6.9 GB).
 *
 * The pattern that triggers it: many <Animated.View> children with all of:
 *   - layer.cornerRadius > 0    (borderRadius style)
 *   - layer.borderWidth > 0     (borderWidth style)
 *   - animated transform        (interpolated from Animated.Value)
 *   - animated opacity          (Animated.Value)
 *
 * Mounted together in a Fabric mounting transaction on iOS 26.5.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import {
  Animated,
  Dimensions,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';

const { width: SW, height: SH } = Dimensions.get('window');

// Bumped counts vs SpeedTestBackground's 5 + 30 — we observed a true-minimal
// pure-RN version did not reproduce in isolation. Tripling the count to
// approximate the surrounding mount pressure of a full screen.
const RING_COUNT = 15;
const STREAK_COUNT = 60;
const CARD_COUNT = 20;

const PALETTE = ['#00BCF2', '#7FB3FF', '#00CC6A', '#FFB54C', '#FF5C5C'];

function App() {
  const ringSeeds = useMemo(
    () =>
      Array.from({ length: RING_COUNT }, (_, i) => ({
        color: PALETTE[(i * 2) % PALETTE.length],
      })),
    [],
  );

  const streakSeeds = useMemo(
    () =>
      Array.from({ length: STREAK_COUNT }, (_, i) => ({
        x: ((i * 53) % 100) * (SW / 100),
        width: 2 + (i % 4),
        height: 15 + (i % 6) * 5,
        color: PALETTE[i % PALETTE.length],
        speedFactor: 0.5 + ((i * 37) % 50) / 100,
      })),
    [],
  );

  const cardSeeds = useMemo(
    () =>
      Array.from({ length: CARD_COUNT }, (_, i) => ({
        title: `Card ${i + 1}`,
        color: PALETTE[i % PALETTE.length],
      })),
    [],
  );

  const rings = useRef(
    Array.from({ length: RING_COUNT }, () => ({
      scale: new Animated.Value(0),
      opacity: new Animated.Value(0),
    })),
  ).current;

  const streaks = useRef(
    Array.from({ length: STREAK_COUNT }, () => ({
      y: new Animated.Value(0),
      opacity: new Animated.Value(0),
    })),
  ).current;

  const shakeX = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    rings.forEach((ring, i) => {
      const animate = () => {
        ring.scale.setValue(0);
        ring.opacity.setValue(0.6);
        Animated.parallel([
          Animated.timing(ring.scale, {
            toValue: 1,
            duration: 1800,
            delay: i * 120,
            useNativeDriver: false,
          }),
          Animated.timing(ring.opacity, {
            toValue: 0,
            duration: 1800,
            delay: i * 120,
            useNativeDriver: false,
          }),
        ]).start(({ finished }) => {
          if (finished) animate();
        });
      };
      animate();
    });

    streaks.forEach((streak, i) => {
      const seed = streakSeeds[i];
      const animate = () => {
        streak.y.setValue(0);
        streak.opacity.setValue(0.7);
        Animated.parallel([
          Animated.timing(streak.y, {
            toValue: 1,
            duration: 1200 * seed.speedFactor,
            useNativeDriver: true,
          }),
          Animated.timing(streak.opacity, {
            toValue: 0,
            duration: 1200 * seed.speedFactor,
            useNativeDriver: true,
          }),
        ]).start(({ finished }) => {
          if (finished) animate();
        });
      };
      animate();
    });
  }, [rings, streaks, streakSeeds]);

  return (
    // Animated.View shake-wrapper at root — mirrors SpeedTestScreen's outer
    // wrapper. The bisect ruled this out as the sole trigger, but include it
    // for fidelity to the production mount tree.
    <Animated.View
      style={[styles.container, { transform: [{ translateX: shakeX }] }]}
    >
      <StatusBar barStyle="light-content" backgroundColor="#0a0a0a" />

      {/* Header chrome — TouchableOpacity-style buttons with border radius. */}
      <View style={styles.header}>
        <View style={styles.headerBtn} />
        <Text style={styles.headerTitle}>iOS 26.5 Fabric repro</Text>
        <View style={styles.headerBtn} />
      </View>

      {/* Sonar rings — JS-driver Animated.Value interpolated to scale. */}
      {ringSeeds.map((seed, i) => (
        <Animated.View
          key={`ring-${i}`}
          style={[
            styles.ring,
            {
              borderColor: seed.color,
              opacity: rings[i].opacity,
              transform: [
                {
                  scale: rings[i].scale.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.05, 3.0],
                  }),
                },
              ],
            },
          ]}
        />
      ))}

      {/* Speed streaks — native-driver Animated.Value on translateY +
          opacity. Each streak has borderRadius (capsule) + borderWidth. */}
      {streakSeeds.map((seed, i) => (
        <Animated.View
          key={`streak-${i}`}
          style={[
            styles.streak,
            {
              left: seed.x,
              width: seed.width,
              height: seed.height,
              borderRadius: seed.width / 2,
              backgroundColor: seed.color,
              borderColor: seed.color,
              opacity: streaks[i].opacity,
              transform: [
                {
                  translateY: streaks[i].y.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-seed.height, SH + seed.height],
                  }),
                },
              ],
            },
          ]}
        />
      ))}

      {/* ScrollView body with cards — each card has borderRadius + borderWidth,
          stacked under the animated layer. Simulates the surrounding mount
          pressure that SpeedTestScreen's content provides. */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        scrollEnabled={false}
      >
        <View style={styles.heroCard}>
          <Text style={styles.heroNumber}>0.0</Text>
          <Text style={styles.heroUnit}>Mbps</Text>
        </View>
        {cardSeeds.map((seed, i) => (
          <View
            key={`card-${i}`}
            style={[styles.card, { borderColor: seed.color }]}
          >
            <Text style={styles.cardTitle}>{seed.title}</Text>
            <View style={[styles.cardChip, { borderColor: seed.color }]} />
          </View>
        ))}
      </ScrollView>

      {/* Three always-mounted modals — RN <Modal visible={false}> still
          allocates the backing UIView and Fabric registers it. Same pattern
          as the production app's DiagnosisModal / UsabilityModal /
          MethodologyModal. */}
      <Modal animationType="fade" transparent visible={false} onRequestClose={() => {}}>
        <View style={styles.modalContent} />
      </Modal>
      <Modal animationType="fade" transparent visible={false} onRequestClose={() => {}}>
        <View style={styles.modalContent} />
      </Modal>
      <Modal animationType="fade" transparent visible={false} onRequestClose={() => {}}>
        <View style={styles.modalContent} />
      </Modal>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0a0a0a',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 60,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  headerBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#00BCF2',
  },
  headerTitle: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  ring: {
    position: 'absolute',
    top: SH * 0.3 - 90,
    left: SW / 2 - 90,
    width: 180,
    height: 180,
    borderRadius: 90,
    borderWidth: 2.5,
  },
  streak: {
    position: 'absolute',
    borderWidth: 1,
  },
  scroll: {
    flex: 1,
    marginTop: 8,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 40,
  },
  heroCard: {
    height: 200,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#00BCF2',
    backgroundColor: '#111111',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  heroNumber: {
    color: '#00BCF2',
    fontSize: 72,
    fontWeight: '900',
  },
  heroUnit: {
    color: '#7FB3FF',
    fontSize: 14,
    marginTop: 4,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 56,
    borderRadius: 12,
    borderWidth: 1.5,
    backgroundColor: '#111111',
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  cardTitle: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
  cardChip: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
  },
  modalContent: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.8)',
  },
});

export default App;
