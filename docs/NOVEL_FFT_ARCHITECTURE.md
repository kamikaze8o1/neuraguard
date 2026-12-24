# CG-MRSSM: Coherence-Gated Multi-Resolution Synchrosqueezed Multitaper

NeuraGuard / NeuraProbe spectral engine (`lib/probe/spectral`).

This document describes the hybrid operator, the numerical contracts, measured
benchmarks, and the technical differentiators versus a fixed-window STFT of the
kind exposed by `AnalyserNode` (and typical consumer suites that still present
a Hann spectrogram as the primary view).

## 1. Why a fixed FFT is not enough

A length-\(N\) Hann STFT at hop \(H\) has three structural limits:

1. **Gabor uncertainty.** Time resolution \(\approx N/f_s\) and frequency
   resolution \(\approx f_s/N\) cannot both be made arbitrarily small.
2. **Leakage and bin quantization.** An off-bin tone is reported at the nearest
   bin centre unless a secondary interpolator is applied.
3. **Transient smear and pre-ringing.** A click is spread across the analysis
   window; linear-phase windows still occupy \(N\) samples of support.

NeuraProbe previously used the browser `AnalyserNode` 4096-point FFT
(\(\approx 11.7\,\mathrm{Hz}\) bins at 48 kHz). That path remains available as a
legacy metric shape, but live incident, reverse-engineering, and Spectral
Command views now run CG-MRSSM on raw PCM.

## 2. Operator definition

For a frame \(x[n]\), \(n=0\ldots N-1\):

\[
\mathcal{C}(x) = \mathcal{G}_{\kappa}\!\left(
  \mathcal{S}_{\mathrm{short}}(x),\;
  \mathcal{R}_{g}(x),\;
  \mathcal{M}_{\mathrm{DPSS}}(x),\;
  \mathcal{Q}(x)
\right)
\]

| Symbol | Path | Role |
|---|---|---|
| \(\mathcal{S}_{\mathrm{short}}\) | Kaiser window, \(N_s\in\{256,512\}\) | Transient clock; hop-scanned energy peak |
| \(\mathcal{R}_{g}\) | Gaussian / Hermite-0 with analytic \(h'\) | Instantaneous frequency + group delay |
| \(\mathcal{M}_{\mathrm{DPSS}}\) | \(K\) Slepian tapers, time-bandwidth \(NW\) | Low-variance PSD for CFAR |
| \(\mathcal{Q}\) | Constant-Q / variable-Q bank | Sub-Hz-to-ultrasonic tonal coverage |
| \(\mathcal{G}_{\kappa}\) | Spectral-kurtosis gate | Prefer short path when SK is high |

### 2.1 Analytic reassignment

With Gaussian window \(h[n]\) and analytic derivative
\(h'[n] = -(t/\sigma^2)h[n]\),

\[
\hat\omega[k] = \frac{2\pi k}{N} - \Im\!\left(\frac{X_{h'}[k]}{X_h[k]}\right),
\quad
\hat t[k] = \Re\!\left(\frac{X_{t h}[k]}{X_h[k]}\right).
\]

Instantaneous frequency in hertz is \(\hat f = \hat\omega\, f_s / 2\pi\).
Group delay \(\hat t\) is in samples relative to the window centre.

### 2.2 Synchrosqueezing

\[
T[m] = \sum_{k:\,\mathrm{round}(\hat f[k]/\Delta f)=m} |X_h[k]|.
\]

Energy is moved to the reassigned bin rather than left at the analysis bin.
The Spectral Command view can display the standard STFT, the reassigned
deposit, or the synchrosqueezed magnitude.

### 2.3 DPSS multitaper

Slepian sequences are computed once per engine construction by FFT-accelerated
power iteration on the Slepian convolution operator (half-bandwidth \(W=NW/N\)).
The PSD is the average of the \(K\) eigenspectra. OS-CFAR then estimates a
local noise floor from a ranked training window so a neighbouring tone does not
inflate the threshold the way cell-averaging CFAR does.

### 2.4 OS-CFAR false-alarm bound

Under exponential noise the OS-CFAR false-alarm probability is

\[
P_{\mathrm{fa}}(\alpha)=\prod_{i=0}^{k-1}\frac{N-i}{N-i+\alpha}.
\]

The engine solves for \(\alpha\) so that the advertised \(P_{\mathrm{fa}}\)
(preset-dependent, \(10^{-3}\) to \(10^{-5}\)) is an upper bound per cell.

### 2.5 Phase-weighted GCC-PHAT

\[
R[\tau] = \mathcal{F}^{-1}\!\left(
  \frac{X_a \overline{X_b}}{|X_a \overline{X_b}|}\, \gamma^2
\right),
\]

where the snapshot coherence weight \(\gamma^2\) down-ranks bins that would
otherwise contribute only phase noise. The peak is parabolically interpolated
to a sub-sample delay and converted to a path-length difference for the 2D
TDoA solver.

### 2.6 Forensic chain

Each frame emits:

- `configFingerprint` = SHA-256 of canonical JSON engine config
- `frameDigest` = SHA-256 of `(index | fingerprint | prevChain | quantized spectrum)`
- `chainDigest` = SHA-256 of `(prevChain | frameDigest)`

The evidence bundle (`neuraguard.spectral-evidence.v1`) re-walks the chain and
records `chainValid`.

## 3. Differentiators versus standard STFT / consumer spectrographs

| Capability | Typical 4096-pt Hann FFT | CG-MRSSM |
|---|---|---|
| Off-bin tone | Nearest bin (\(\approx 2.3\,\mathrm{Hz}\) error in the 2 kHz test) | Reassigned IF (\(\lt 10^{-4}\,\mathrm{Hz}\) on the same tone) |
| Close tones | One smeared lobe when spacing \(\approx\) one coarse bin | Synchrosqueezed peaks resolved in the tonal preset |
| Click time | Smeared across the long window | Group delay recovers the impulse index to \(\lt 8\) samples; short-path scan agrees |
| PSD variance | Single taper | DPSS multitaper |
| Detection | Peak-minus-mean heuristic | OS-CFAR with explicit \(P_{\mathrm{fa}}\) |
| Cross-channel delay | Not in the legacy analyser path | Sub-sample GCC-PHAT |
| Provenance | None, or a non-cryptographic checksum | SHA-256 config fingerprint + frame chain |

iZotope RX / Insight are professional restoration and metering suites built
around high-quality STFTs, spectrogram repair, and loudness. CG-MRSSM is not a
clone of those products. It is a forensic spectral operator aimed at
reassigned time-frequency concentration, robust detection, and evidentiary
reproducibility on-device.

## 4. Benchmarks (Node 22, this repository)

Measured with `npm test` and the calibration stimuli in `lib/probe/spectral/signals.ts`.

| Test | Result |
|---|---|
| FFT Parseval, \(N=1024\) random frame | \(\lvert r-1\rvert < 10^{-10}\) |
| Engine Parseval on a 3 kHz tone | \(\lvert r-1\rvert < 10^{-6}\) |
| Off-bin tone 2000.37 Hz, \(N=8192\) | nearest-bin error \(2.323\,\mathrm{Hz}\); reassigned error \(2.7\times 10^{-5}\,\mathrm{Hz}\) |
| Linear chirp IF | finite sub-bin IF; error \(< 80\,\mathrm{Hz}\) at window centre |
| Tones at 2000 Hz and 2030 Hz | two peaks in the tonal / squeezed view |
| Unit impulse at sample 1500, \(N=2048\) | group-delay index error \(< 8\) samples |
| Tone at 4320 Hz, 6 dB SNR | CFAR or peak hit; noise-only FA rate \(< 0.02\) |
| GCC-PHAT, 17-sample chirp delay | \(\lvert\hat\tau-17\rvert < 0.6\) samples |
| Forensic chain | identical inputs → identical SHA-256 digests |
| Forensic frame latency, \(N=4096\), 4 tapers | \(\approx 10.8\,\mathrm{ms}\) mean (budget \(80\,\mathrm{ms}\)) |

Reproduce:

```bash
npm test
npx tsx --test tests/spectral/*.test.ts
```

## 5. Runtime integration

| Surface | Path |
|---|---|
| Spectral Command GUI | `/probe/spectral` |
| Incident monitor | `/probe/incident` (CG-MRSSM live metrics + waterfall) |
| Reverse engineering | `/probe/triangulate` tab 3 |
| GCC-PHAT delay lab | `/probe/triangulate` tab 2 |
| Engine | `lib/probe/spectral/engine.ts` |
| Live / demo adapter | `lib/probe/spectral/live.ts` |

Presets: `forensic`, `ultrasonic`, `transient`, `tonal`.

Demo stimuli (no microphone): linear chirp, close tones, impulse+tone,
ultrasonic PRF train, tone in noise.

## 6. Numerical robustness

- Non-finite and denormal samples are flushed before analysis.
- All hot-path buffers are allocated in the `SpectralEngine` constructor.
- Parseval ratio is reported on every frame.
- CFAR and peak pickers ignore non-finite bins via guarded logs (`db10`/`db20`).

## 7. Patent-oriented claim hooks

These are technical hooks for a later filing discussion, not legal claims.

1. A coherence-gated hybrid that fuses a short Kaiser transient clock, an
   analytically differentiated Gaussian reassignment path, and a DPSS
   multitaper PSD in one deterministic frame.
2. Synchrosqueezed deposition driven by the analytic Gaussian IF estimator,
   used as the primary forensic spectrogram rather than a display-only overlay.
3. OS-CFAR on the multitaper PSD with a solved scale \(\alpha(P_{\mathrm{fa}})\)
   and a published per-cell false-alarm bound.
4. Coherence-weighted GCC-PHAT whose delay feeds a 2D TDoA solver.
5. A SHA-256 frame chain that binds the canonical engine configuration to each
   quantized spectrum for evidentiary replay.

## 8. Limits

- Phone microphones still band-limit near 20–24 kHz; ultrasonic claims above
  that require external hardware.
- Snapshot GCC-PHAT coherence is not a multi-frame MSC estimate.
- Variable-Q here is a constant-Q Goertzel-style bank, not a full NSGT.
- The engine is an educational / forensic demonstrator, not a certified
  measurement instrument.
