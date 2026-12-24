# Decoder, Resynthesis, and SaaS Architecture

This document covers the universal decoder and playback deck built on CG-MRSSM, plus the optional multi-tenant SaaS shell.

## 1. Universal decoder

Incoming PCM arrives from the microphone, a WAV/PCM upload, or a built-in stimulus (AM, FM, FSK, DTMF, ultrasonic beacon).

### Carrier lock

The carrier is the parabolic-interpolated peak of a zero-padded FFT. CG-MRSSM reassigned peaks and phase-coherence telemetry from `SpectralEngine` confirm the lock.

### Modulation classifier

`classifySignal()` scores:

| Kind | Primary cue |
|---|---|
| Carrier | Stable IF, low envelope variance |
| AM | Envelope AC energy, weak IF/envelope correlation |
| FM | IF AC energy, quiet envelope |
| LFM | Median IF walks across the buffer |
| FSK | Bimodal IF |
| Ultrasonic | Carrier ≥ 15 kHz |
| Comb | CG-MRSSM harmonic comb |
| Impulse | High crest factor |
| DTMF | Dual Goertzel lock on the 4×4 keypad grid |

Each result includes carrier, bandwidth, modulation index/rate, SNR, and confidence.

### Demodulation

- **Hilbert analytic signal:** FFT, double positive frequencies, zero negative frequencies, IFFT.
- **AM:** `|z[n]|` minus the mean, then lowpass.
- **FM:** unwrapped phase derivative of `z[n]`, minus the locked carrier.
- **PM:** analytic phase minus `2π f_c n / f_s`.
- **Heterodyne:** quadrature mix to I/Q, lowpass, optional re-modulation to 1 kHz for ultrasonic audition.

### Digital decode

- FSK: symbol-synchronous IF slice against a bimodal midpoint.
- ASK: envelope slice.
- BPSK: coherent I-channel after mixing to the locked carrier; polarity ambiguity is allowed.
- DTMF: sliding Goertzel on the standard low/high groups.

Recovered symbols are packed to bits, hex, and printable ASCII when the frame length allows.

## 2. Phase-coherent isolation and playback

Isolation mixes the locked carrier to baseband, lowpasses I/Q, and remodulates. The residual is `original − isolated`.

Playback modes on `/probe/spectral`:

1. Original
2. Isolated spectral component
3. Demodulated baseband
4. Heterodyne ultrasonic-to-audible

A phase vocoder time-stretches without pitch shift. Soft limiting (`tanh`) keeps speaker headroom. Isolated and baseband buffers export as PCM16 WAV. The SHA-256 provenance hash binds sample rate, length, class, carrier, and recovered payload.

## 3. SaaS shell

When `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are unset, the app uses a process-local demo workspace so Vercel previews and `next dev` work with no secrets.

Production path:

- Supabase Auth + Postgres schema in `supabase/migrations/001_saas.sql`
- RLS on every tenant table; membership is `auth.uid()`, never `user_metadata`
- Plans: Free, Pro, Enterprise Forensic
- Daily quotas for frames, decoder jobs, exports, and API requests
- API keys hashed with SHA-256 at rest
- Stripe Checkout + Billing Portal + signed webhooks, all returning 503 when Stripe env is missing

### HTTP API

| Route | Purpose |
|---|---|
| `POST /api/v1/spectral/analyze` | CG-MRSSM frames, peaks, SHA-256 chain |
| `POST /api/v1/spectral/decode` | Classification, digital payload, provenance |
| `GET/POST /api/workspace` | Usage, keys, vault |
| `POST /api/billing/checkout` | Stripe Checkout session |
| `POST /api/billing/portal` | Stripe customer portal |
| `POST /api/billing/webhook` | Signed plan updates |
| `GET /api/verify/[hash]` | Public evidence lookup |
| `/verify/[hash]` | Read-only verification view |

Authenticate with `Authorization: Bearer <api-key>` or `x-api-key`. Local mode falls back to the demo workspace when no key is sent.

## 4. Environment

Copy `.env.example`. Required only for production SaaS:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `STRIPE_PRICE_PRO`
- `STRIPE_PRICE_ENTERPRISE`
- `NEXT_PUBLIC_APP_URL`

Apply `supabase/migrations/001_saas.sql` before enabling Supabase mode.

## 5. Patent-oriented claim hooks

1. CG-MRSSM carrier lock feeding a modulation classifier that jointly uses reassigned IF, envelope statistics, and DTMF/Goertzel evidence.
2. Quadrature isolation and residual subtraction tied to the same locked carrier used for forensic hashing.
3. Ultrasonic heterodyne audition that preserves the analytic envelope while translating the carrier into a safe audible band.
4. Tenant-scoped forensic vault whose public verify URL is the SHA-256 of the decode provenance record.

## 6. Verification

```bash
npm test
npm run typecheck
npx next lint
npm run build
```

Decoder tests cover AM/FM correlation, ultrasonic heterodyne, FSK/ASK/BPSK/DTMF, isolation fidelity, time-stretch, and WAV round-trip. SaaS tests cover tenant isolation, quota enforcement, and Stripe webhook signatures.
