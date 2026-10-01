# IBM Plex, self-hosted

These are IBM Plex Sans and IBM Plex Mono, © IBM Corp., under the SIL Open Font License 1.1
(`OFL.txt`, the release archives' `LICENSE.txt`; decision OD11). No npm package carries them.

They are the Latin-1 split of Sans 400 and 600 and of Mono 400 and 600, plus the Pi and Greek splits
of Sans (for → ≥ and σ χ), copied unmodified from each archive's `fonts/split/woff2/`. The
`unicode-range` of each `@font-face` in `ui/app.css` is copied from the release's own split CSS
(`fonts/split/woff2/IBMPlex{Sans,Mono}-{Regular,SemiBold}.css`).

`src/fontCoverage.test.ts` reads every file's character table against the characters its role
shows, and `src/budgets.test.ts` holds the files to 250,000 B.

## Releases

| Face | Release tag | Archive |
|---|---|---|
| Sans | `@ibm/plex-sans@1.1.0` (2024-11-13) | https://github.com/IBM/plex/releases/download/%40ibm/plex-sans%401.1.0/ibm-plex-sans.zip |
| Mono | `@ibm/plex-mono@2.5.0` (2026-06-11) | https://github.com/IBM/plex/releases/download/%40ibm/plex-mono%402.5.0/ibm-plex-mono.zip |

The archives' SHA-256, as downloaded on 2026-09-29:

```
fb365d910566e6d199cc2c15579a7dd9a267128e18431a394ed81f1970c69200  ibm-plex-sans.zip
6d23f01257663d8cc49a0d64c22ced630b79e0e2a0ac08a0da86e9a38bbc481c  ibm-plex-mono.zip
```

The Mono archive's matches the digest GitHub lists for the asset; the Sans release lists none.

## SHA-256

`cd web/src/fonts && sha256sum *.woff2`:

```
e8993d946649b9d01abb1ed06d574b19d8ea3e66b5c3948602db335c44c18e56  IBMPlexMono-Regular-Latin1.woff2
b7acd05041ab65f3b7039e218ddd893065e11a07e85ea85019473152a51b6b7d  IBMPlexMono-SemiBold-Latin1.woff2
3b8a8b6b655aeba128d65b7a5904766d743574e19450b83a7185facfe285ae15  IBMPlexSans-Regular-Greek.woff2
b5ad7bd39f996144915f0ad9849a90183b27d8c28ad97ed98af5b1bebc51f6b1  IBMPlexSans-Regular-Latin1.woff2
1487059829a180f975627e473acc81ff22c2c0faf1da09b314c27eeb41b7f2e4  IBMPlexSans-Regular-Pi.woff2
b262d4716b1ae6f02171ecd562c7f816e8b6d31dd0fc2f4b6cef1455f7ff84b6  IBMPlexSans-SemiBold-Greek.woff2
fff0ab3a88b0b4aa0b693e4f0201359a15183b08e3fa5696d1918d8f0ade8ad5  IBMPlexSans-SemiBold-Latin1.woff2
768421433d850d3a30118dddf05972625d99ee49bc32c5a8fd26bbe020c4d0f9  IBMPlexSans-SemiBold-Pi.woff2
```
