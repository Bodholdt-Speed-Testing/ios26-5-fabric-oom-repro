# iOS 26.5 + React Native Fabric — `RCTGetBorderImage` CG-raster OOM

A reproducer scaffold for an iOS 26.5 (23F77) regression that crashes React
Native 0.85.3 + New Architecture (Bridgeless + Fabric) Release builds at
launch via a runaway CoreGraphics raster cache allocation in
`RCTGetBorderImage` / `UIGraphicsImageRenderer`.

Filed at: https://github.com/facebook/react-native/issues/PENDING

## What this project is — and what it isn't

This is the **structural pattern** we believe triggers the bug, isolated into
a fresh `npx @react-native-community/cli@latest init` project on RN 0.85.3.

**This standalone project does not crash on its own on the affected device.**
We ran two cycles (5 rings + 30 streaks, then 15 rings + 60 streaks + 20
cards + 3 modals + header chrome). Both booted cleanly on iPhone 17 Pro Max
running iOS 26.5 (23F77).

The crashing production app (a React Native cellular speed test) renders
essentially the same pattern but inside a much larger mount context:
`@shopify/react-native-skia` initialized, `react-native-reanimated@4.3.1`
runtime active, a 4.5 MiB Hermes JS bundle evaluating, AsyncStorage +
Keychain native calls at startup, multiple authentication/onboarding
screens already mounted. **In that surrounding VM pressure, the bug
reliably reproduces 100% of the time.**

Same source compiled into the same Release binary boots cleanly on iOS
26.4.1. Only the OS upgrade reproduces.

So this repo is the **most isolated form of the pattern we have**, not a
self-contained minimal reproducer. We are publishing it as the closest
shareable artifact while the full diagnosis is filed; if a React Native
maintainer wants a richer reproducer we can extract a stripped fork of the
production app.

## The pattern we believe is the trigger

A view tree where 5+ child `<Animated.View>` nodes have all of:

- `borderRadius` (UIView `layer.cornerRadius > 0`)
- `borderWidth` (UIView `layer.borderWidth > 0`)
- An animated `transform: [{ scale: Animated.Value.interpolate(...) }]`
  (JS-driver Animated.Value — `useNativeDriver: false`)
- An animated `opacity` (same driver)

The crashing production app renders 5 such rings + 30 streaks
(`borderRadius` + `borderWidth` + native-driver `translateY` + opacity),
mounted as siblings under a single full-screen background container, inside
a screen that's also mounting modals + scroll content + cards.

See `App.tsx` in this repo for the structural template.

## Production crash signature

```
W ... ReactInstance: evaluateJavaScript() with JS bundle
LLVM ERROR: OOM: error_code(value = 12, ...message = Cannot allocate memory)
App terminated due to signal 6.
```

The `LLVM ERROR` is Hermes' embedded `llvh::report_fatal_error` printing
when its GC cannot allocate — not the LLVM JIT. There is no JavaScript
exception.

**Faulting thread (Hermes JS runtime):**

```
abort
hermesvm::hermesFatalErrorHandler
llvh::report_fatal_error
GCBase::oom
HadesGC::OldGen::allocSlow
HadesGC::youngGenCollection
Interpreter::interpretFunction
TimerManager::attachGlobals  (lambda)
```

**Main thread (UI / Fabric mounting):**

```
argb32_mark_constmask
RIPLayerBltShape
ripc_Render
ripc_DrawPath
CG::DisplayList::executeEntries
-[UIGraphicsImageRenderer imageWithActions:]
RCTGetBorderImage
RCTAddContourEffectToLayer
-[RCTViewComponentView finalizeUpdates:]
-[RCTMountingManager performTransaction:]
```

**`vmSummary` line at crash:**

```
CG raster data        6.9 GB     18,902 regions
```

(Out of ~8.8 GB total VM at the moment of abort. 18,902 raster regions is
roughly 200–500× what we would expect for the offending view tree.)

## Bisect

5-cycle render bisect on the failing device (each cycle = full Release
build + uninstall + reinstall + Trust + console launch, ~10 min/cycle):

| Cycle | App state | Result |
|---|---|---|
| 1 | 3 always-mounted modals stripped from SpeedTestScreen, body intact | crashes (`std::bad_alloc` — signature changes from `LLVM OOM`) |
| 2 | + full ScrollView body + post-ScrollView overlays stripped | crashes (`LLVM ERROR: OOM`) |
| 3 | + theme background + header chrome stripped (only `Animated.View` wrapper) | **boots cleanly** |
| 4 | Theme background re-enabled, header still stripped | crashes (`std::bad_alloc`) |
| 5 | Same as cycle 4 but outer `Animated.View` swapped for plain `<View>` | crashes (`std::bad_alloc`) |

Cycle 5 specifically rules out the outer animated wrapper as the trigger.
The trigger is the background subtree itself — 5 rings + 30 streaks each
with `borderRadius` + `borderWidth` + animated transform/opacity.

## Workaround

The production app worked around this by rewriting the offending background
component in [`@shopify/react-native-skia`](https://github.com/Shopify/react-native-skia).
Skia draws all its content to one GPU surface and never calls
`RCTGetBorderImage` / `UIGraphicsImageRenderer`. After the rewrite, the
production app boots cleanly on iOS 26.5.

## Versions

```
react-native: 0.85.3
react: 19.2.3
hermes-engine: 250829098.0.10
New Architecture: enabled (default for 0.85.3; Bridgeless + Fabric)
Device: iPhone 17 Pro Max (iPhone18,2)
Device iOS: 26.5 (23F77) — exact crashing version
Last-known-good iOS: 26.4.1
Xcode: 26.x
```

## Running this repo

```sh
npm install
cd ios && bundle install && bundle exec pod install && cd ..
npx react-native run-ios --mode Release
```

The app boots and animates cleanly — this scaffold does not reproduce the
OOM standalone. To observe the production-scale allocation pattern you need
the production app's full mount tree (Skia + Reanimated 4 + ~4.5 MiB JS
bundle + auth/onboarding flow already mounted). We are open to extracting a
stripped fork of the production app if it would help upstream diagnosis.
