# ARU

**A K-beauty web app that picks cosmetics for your skin from a photo of your face or five questions, and shows whether today differs from your usual.**

[한국어](README.ko.md) | English

[Open the service](https://aru-beauty.vercel.app) · [3-minute video](https://youtu.be/oc-ccLo-yn0) · [Validation with clinics and cosmetics companies](docs/poc/README.md) (Korean) · [Engineering guide](docs/engineering-guide.md)

| 1. Start | 2. Take a photo | 3. See today's focus | 4. Learn your texture | 5. Compare with your usual |
|---|---|---|---|---|
| ![Home screen: What goes on my face today?](docs/images/readme/en-home.webp) | ![Camera screen saying the face is farther than last time](docs/images/readme/en-scan.webp) | ![Photo result: today's focus is slight redness on the cheeks, with one product under it](docs/images/readme/en-point.webp) | ![Result screen: your skin is Cream](docs/images/readme/en-type.webp) | ![Comparison card: redness more than usual](docs/images/readme/en-compare.webp) |

<sub>Every screen here was captured from the build of 2026-12-29. The face on the camera screen is computer-drawn, not a real person, and the earlier photos and weekly entries are examples.</sub>

## At a glance

| Question | Answer |
|---|---|
| **Who it is for** | K-beauty buyers with too many products to choose from, and people who want to look back at whether something new suited them |
| **What it does** | Points at the one place in your photo to start with and shows a product for it. With the questions answered, it names your skin after one of eight cosmetic textures and shows up to three products per category with the reason each was picked |
| **What it needs** | One photo of your face, or five questions. Do both and they count together. No account, and the questions alone go all the way |
| **Where it runs** | A phone browser, in Korean, English, Japanese, Simplified Chinese and Arabic |
| **Where the photo goes** | By default it is read on the phone and not saved. Anything that sends it elsewhere is switched on only by a separate consent |
| **Is it medical** | No. It is a preference label for choosing cosmetics. It does not diagnose or treat |

## Why it exists

| What makes choosing hard | ARU's answer |
|---|---|
| Too many products, too many exaggerated claims | At most three per category, each with its reason and the ingredients to avoid |
| "Oily" and "dry" do not describe my skin | Shine, tightness and reactivity combine into a name you can picture, such as Water Gel or Cream |
| Whether a new product suited me is a matter of memory | A weekly log of three taps, and a camera comparison against your own earlier photos only |
| I cannot tell a recommendation from an advert | Ranking is not for sale, and whether a link pays ARU is written right above its button |

## How it is used

```mermaid
flowchart LR
    A(["Home"]) --> G["Photo of your face"]
    G --> P["Today's focus<br/>one place, one product"]
    P --> E
    P --> B["Five questions"]
    A -- "no photo" --> B
    G -. "if none can be taken" .-> B
    L(["A link from a friend"]) --> B
    B --> C["Your texture<br/>one of eight"]
    C --> D["Matching products<br/>morning and evening routine"]
    D --> E["Retailers"]
    C --> F["Send it to a friend<br/>see what you could share"]
    C -. "add a photo<br/>and pick again" .-> G
    D --> H["Weekly log<br/>three taps"]
    H -- "again next week" --> H
    G -- "scan again another day" --> I["Compared with your usual"]
```

Refusing the camera, or a camera that fails, never blocks the way through the questions. When it is too dark, or the photo
keeps failing, a way to the questions appears under the photo button after 15 seconds. When the browser inside KakaoTalk or
Instagram blocks the camera, the address can be copied and opened in Safari or Chrome. A poor photo is left out of the
recommendation, and the result says so.

### Today's focus

The camera reads three things, and each has one colour and texture of its own. The drawing on the home screen, the mark on
your photo and the mark on a product are the same, so you can see which part of your face a product was picked for.

| Reading | Where | Colour and texture | Ingredients looked at first |
|---|---|---|---|
| Oil | Forehead and nose | Blue water gel | Sebum balance |
| Redness | Cheeks | Pink cream | Soothing |
| Pores/texture | Cheeks | Green jelly | Texture care |

The strongest reading that the picks use is today's focus; oil that is only slight is not used. When nothing stands out,
there is no focus and no product. The photo on the result screen is there only while that screen is open and is saved nowhere.

### Where the shop button goes

| Screen language | First button | Searches for |
|---|---|---|
| Korean | Olive Young, then Naver and Coupang | The Korean product name |
| English | Web search | The English product name and "buy" |
| Japanese, Chinese, Arabic | Web search | The English product name and that language's word for buying |

Shops abroad sell under the English name, so this way the first link was a shop abroad for 20 of the 22 products. By the
Korean name it was 2. These were counted on 2026-12-29 with a web search other than Google, and whether those shops deliver
to a reader's country was not checked.

## Screens

| Questions | Matching products | Retailers and care | Weekly log |
|---|---|---|---|
| ![Question screen](docs/images/readme/en-survey.webp) | ![Products screen](docs/images/readme/en-products.webp) | ![Care screen](docs/images/readme/en-care.webp) | ![Log screen](docs/images/readme/en-log.webp) |
| One question per screen. Choosing moves you on | Up to three per category, with the reason and the ingredients to avoid | Says above the button whether the link pays ARU, and when to see a clinic | Three taps save this week |

### The eight textures

Three of the questions decide the name. No type is better than another.

| Texture | Shine | Tight underneath | Reacts to something new |
|---|---|---|---|
| Water Gel | yes | yes | slowly |
| Jelly | yes | yes | quickly |
| Dew | yes | no | slowly |
| Foam | yes | no | quickly |
| Cream | no | yes | slowly |
| Melting Balm | no | yes | quickly |
| Milk | no | no | slowly |
| Cotton | no | no | quickly |

## Camera and AI

### From one photo to a result

```mermaid
flowchart TB
    subgraph phone["On the phone only"]
        direction TB
        A["The camera finds the face"] --> B{"Brightness, distance, glare,<br/>steadiness, sharpness fine?"}
        B -- "no" --> C["Says what to change"] --> A
        B -- "yes" --> D["Takes the photo after 3 seconds"]
        D --> E["Reads numbers from the forehead,<br/>nose, cheeks and chin"]
        E --> F["Today's oil, redness<br/>and texture levels"]
        E --> G["Compares with your earlier numbers<br/>ARU's own model"]
    end
    D -. "only with a separate consent" .-> H["A second look by an outside AI"]
```

If you are farther away or in different light than last time, ARU says so **before** the photo is taken. Comparing two
photos from different conditions reads the lamp, not the skin.

### Two readings, trusted differently

| | Today's level (a little oil, low redness…) | Compared with your usual (more than usual…) |
|---|---|---|
| Who answers | A formula written by people | **ARU's own AI model**, `scan-3` |
| Compared with what | Fixed cut points | The same person's earlier photos |
| When it cannot tell | Advises another photo | Says it is hard to tell |
| Status | In use | In use, and labelled on screen as still being tested |

### How the model improves itself

One command is one round. A new model has to pass **every** gate below, and the round is recorded whether it wins or loses.

```mermaid
flowchart TB
    A["1. Draw new faces,<br/>each person on two days"] --> B["2. Compare 12 ways of teaching<br/>and choose one"]
    B --> C["3. Teach a challenger"]
    R["Real people's data<br/>only with permission"] -.-> C
    C --> G
    subgraph G["4. Four gates"]
        direction LR
        G1["Beats today's model on<br/>people neither has met?"] ~~~ G2["Beats the old way of teaching<br/>on the same faces?"] ~~~ G3["No worse on any skin tone<br/>or on bare faces?"] ~~~ G4["Reports no change<br/>that did not happen?"]
    end
    G -- "all passed" --> H["Becomes the model"]
    G -- "any failed" --> I["Today's model stays"]
    H --> J["5. Record the result<br/>and start again from 1"]
    I --> J
```

### Results so far

How far off each one is when reading how much the skin changed, on 239 drawn people none of them had met. The scale runs
from 0 to 1 and lower is better.

| | Oil | Redness | Texture | Average |
|---|---|---|---|---|
| Formula written by people | 0.194 | 0.125 | 0.200 | 0.173 |
| Previous model `scan-2` | 0.085 | 0.043 | 0.092 | 0.073 |
| **Today's model `scan-3`** | **0.080** | **0.039** | **0.082** | **0.067** |

> **What is not known yet.** All of these numbers come from computer-drawn faces. ARU does not own a single labelled photo
> of a real person, so how well this holds on real skin is unknown. That is why ARU does not call itself accurate, and why
> the next step is the validation below. The step from `scan-2` to `scan-3` barely changes what a user hears, because the
> app speaks cautiously on purpose. Every measurement is in [docs/scan-model.md](docs/scan-model.md) (Korean).

## Validating with clinics and cosmetics companies

The procedure for checking the camera's readings against a partner's own instruments is ready.

```mermaid
sequenceDiagram
    participant P as Partner
    participant U as Participant
    participant A as ARU
    P->>A: Agree on instruments and pass marks, fixed before measuring
    U->>P: Consent to comparison, and separately to teaching
    P->>U: First visit. Instrument, then two photos in the same spot
    P->>U: Next visit. The same again in the same spot
    P->>A: Measurements file, numbers instead of names
    A->>P: Validation report. Pass, fail or too few people, as it came out
    A->>A: Teach again, only from those who allowed it
```

The report answers four questions. Do two photos of the same face agree? Does the order match the instrument? Does the
reading follow when the skin changes? Is it better than today's formula? Results are given per skin tone and age band, and any band
with fewer than 20 people is reported as "not evaluated".

A partner's participants leave no photo behind, not even on the phone. Only the numbers read from it and a participant
number go into the file. Their screens show no products and no button to the consumer questions.

What to prepare, the schedule of a day and the measurements template are in [docs/poc/README.md](docs/poc/README.md)
(Korean). No partner has run it yet.

## Privacy

```mermaid
flowchart LR
    A["Photo"] --> B["Read on the phone,<br/>only numbers are kept (default)"]
    A -. "consent to AI analysis" .-> E["Outside AI<br/>ARU keeps no copy"]
    A -. "research participant consents to storage" .-> F["Private storage<br/>due for deletion after 180 days"]
    C["Answers, weekly log"] --> D["Stay on the phone (default)"]
    G["Email address"] -. "asked for by the user" .-> H["Reminders at 2 and 4 weeks<br/>due for deletion 30 days after"]
```

A dotted line exists only after its own consent. The two photo consents are never merged, and refusing both still gives a
result. Whatever is on the phone can be deleted on the [privacy screen](https://aru-beauty.vercel.app/privacy).

## Where it stands

| Area | Status | What it needs next |
|---|---|---|
| Web service | Live in five languages | Measurement switched on, which waits for the blanks in its notice and a legal check |
| Camera | Basic flow checked on one Android phone, before the December redesign | Real iPhones, the browsers inside KakaoTalk and Instagram, and more kinds of light |
| Own AI model | `scan-3` in use, checked on drawn faces only | Real people's photos and measurements |
| Validation with partners | Procedure, templates and report tool ready | A first partner |
| Email reminders | Code finished | A verified sending domain and a real delivery test |
| Android app | Signed app file built | Google Play developer identity check |
| Income | None yet. Retailer links earn nothing | Affiliate accounts, then a test of one paid feature |

The verified evidence and the open conditions are kept in [docs/STATUS.md](docs/STATUS.md) (Korean).

### The numbers that open the next step

These are targets, not results. A step that is not passed stops the ones after it.

| Step | Pass | Stop |
|---|---|---|
| 1. 100 strangers | 70 finish the test and 6 share it | Fewer than 100 start within two weeks |
| 2. 1,000 per language | 80% finish, 12% share | Sharing under 5% after two rewrites of the result |
| 3. Coming back | 10% still log in week 4 | Under 5% |
| 4. One paid feature | 1% of those who saw a result pay | Under 0.3% |

The reasoning and the arithmetic are in [docs/redesign-2026-12.md](docs/redesign-2026-12.md) (Korean).

## System

```mermaid
flowchart LR
    U["Phone browser"] --> W["Web app<br/>Next.js on Vercel"]
    U --> M["Face finding<br/>MediaPipe"]
    U --> S["Own model<br/>scan-3"]
    U --> L[("Phone storage")]
    W -. "consented photos only" .-> AI["Gemini / OpenAI"]
    W -. "research participants only" .-> DB[("Private database<br/>Supabase")]
    W -. "subscribers only" .-> E["Email<br/>Resend"]
    W --> O["Retailers<br/>allow-listed"]
```

Face finding and ARU's own model run on the phone, not on a server. Recommendations and their reasons are worked out in the
browser too.

## Run it yourself

Node.js 20 or later. No API key is needed for the questions, the recommendations or the on-device camera reading.

```bash
git clone https://github.com/seonkistall/aru.git
cd aru
npm install
npm run dev        # http://localhost:3000
```

Environment variables, tests, deployment and the Android build are in the
[engineering guide](docs/engineering-guide.md).

## Documents

| To find out | Read |
|---|---|
| Structure, setup, tests, release | [Engineering guide](docs/engineering-guide.md) · [Architecture](docs/architecture.md) |
| Product promise, scope and metrics | [Product requirements](docs/PRD.md) |
| What is verified and what is left | [Release status](docs/STATUS.md) |
| Why this direction, and when to stop | [December 2026 redesign](docs/redesign-2026-12.md) |
| The AI model's measurements and limits | [Scan model](docs/scan-model.md) |
| Validation with clinics and companies | [Partner guide](docs/poc/README.md) |
| Rules and backlog of the automatic improvement work | [AUTOPILOT](docs/AUTOPILOT.md) |
| OpenAI Build Week, July 2026 | [Submission](docs/buildweek/SUBMISSION.md) · [Build log](BUILDLOG.md) |

Please check with the repository owner before reusing or redistributing this code. Dependencies and assets keep their own
licences.
