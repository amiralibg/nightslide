# Car sprite credits

The car sprites (`viper.svg`, `pip.svg`, `bolt.svg`, `brute.svg`, `kaze.svg`) are
original hand-crafted vector art made for NIGHTSLIDE (top-down, nose pointing +x
to match the sim's heading-0 convention). No external assets; nothing to credit.

Any car without a `spriteAsset` (see `src/config/cars.ts`) falls back to the
procedural art in `src/game/CarArt.ts`, so dropping in new art is zero-risk:
add the file here and point the model's `spriteAsset` at it.
