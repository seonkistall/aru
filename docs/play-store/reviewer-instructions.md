# Google Play reviewer instructions

Package: `com.seonkistall.aru`

Version: `1.1.0 (11000)`

Login: none required

Language: the first launch follows the device language when it is Korean, English, Japanese, Chinese or Arabic, and is English otherwise. The menu at the top right (the button named “Language”, showing the current one) changes it at any time. Labels below are the English text, with the Korean in parentheses.

## Primary review path without camera

1. Launch ARU and select **No photo: answer 5 questions** (사진 없이 질문 5개로 찾기).
2. Answer five short questions. Each of the first three moves on by itself after a tap.
3. Read the result: one of eight cosmetic texture types, with a bar for shine, tightness and reactivity.
4. Select **See products for my skin** (나에게 맞는 제품 보기). Up to three cosmetic options appear per product category, each with a link to a seller. The routine is in the next tab, **Routine** (루틴).
5. At the bottom of the result, select **Privacy & consent** (개인정보와 동의) to open `/privacy`, then inspect or delete device-local data.

This path is fully functional without granting camera permission, creating an account or providing an email.

## Optional camera path

1. Tap the ARU logo at the top to go Home, then select the **Scan** (촬영) tab at the bottom. If Home has no tabs (a first launch, or after deleting the data), select **Scan my face for products** (얼굴 찍고 제품 찾기) instead.
2. Read the pre-capture explanation, then select **Check my skin with the camera** (카메라로 살펴보기).
3. Chrome requests camera access for `https://aru-beauty.vercel.app`; the Android wrapper itself declares no native camera permission.
4. Use the front camera in portrait orientation. The preview is mirrored for the user. Hold the face inside the guide in soft, even light.
5. The quality gate checks face alignment, skin-region lighting, glare, and sharpness before capture. The user may retake the frame.
6. Under **Capture options** (촬영 옵션), **More detailed AI analysis** (더 자세한 AI 분석) is optional. If left unchecked, the scan continues with on-device processing.
7. The result shows the photo with what was read on it and, when something stood out, **Today's focus** (오늘의 포인트) with one cosmetic product for it. The photo is kept in the page's memory only and goes when the screen is left.
8. Continue to the five questions, or straight to the result if they were already answered.

If camera access is denied, unavailable, or model loading fails, select **Answer 5 questions instead** (카메라 없이 질문 5개로 시작하기). The reviewer never needs to grant AI transfer consent.

## Weekly log

`/log` keeps three taps a week and any product names the user types. Both stay in the browser's storage on the device and are deleted from `/privacy`.

## Data and email checks

- `/privacy`: inspect local counts, export eligible research records, or delete all ARU device data.
- Reminder email is optional and disabled until both an email and explicit checkbox are provided.
- Every reminder email contains a signed unsubscribe URL. Live email verification requires the release owner's verified Resend domain and test inbox.

## Restricted routes

`/ops`, `/eval`, and `/pilot` are internal research/operations tools and are blocked in production. They are not part of the consumer review path.

## External owner data still required

- Public support email: `<PLAY_SUPPORT_EMAIL_REQUIRED>`
- Developer/legal name: `<PLAY_DEVELOPER_NAME_REQUIRED>`
- Play App Signing distribution certificate fingerprint for final Digital Asset Links
