# 安卓 app

這個資料夾把 [roadtripbutler.com](https://roadtripbutler.com) 做成安卓 app。app 裡沒有另一份行程或資料，打開就是網站本身，佔滿整個畫面。**網站更新，app 就跟著更新**，不用重新安裝或重新上架。

- **用手機裡的 Chrome 顯示**，做法是 Google 的 [Trusted Web Activity](https://developer.chrome.com/docs/android/trusted-web-activity/quick-start)。在 Chrome 排過的行程，app 裡也在；沒有網路時能用的東西也一樣。
- **沒有 Chrome 的手機**（在中國大陸買的多半沒有）會改用手機自己的瀏覽器打開，上方看得到網址列。
- **app 不要任何權限。** 要用定位時，由瀏覽器來問。
- **別人分享的行程連結，點了會在 app 裡打開。**
- **要清掉網站存的資料，長按圖示選「Site Settings」。** 這行字由 Google 的元件提供，只有英文。
- 需要 Android 8 以上。

## 三種裝法

| | 花費 | 要做什麼 | 限制 |
|---|---|---|---|
| 從 Chrome 加到主畫面 | 免費 | 打開網站，按右上角 ⋮，選「加到主畫面」再選「安裝」 | 今天就能用；要自己告訴別人怎麼做 |
| 直接裝 APK 檔 | 免費 | 把檔案傳到手機，點開安裝 | 手機會提醒來源不明；見下面「不經過商店」 |
| Google Play | 一次 25 美元 | 開發者帳號、驗證身分、先做封閉測試 | 個人帳號要先有 12 個人連續測試 14 天 |

## 網站認得 app，網址列才會消失

網站的 `/.well-known/assetlinks.json` 列出自己認得哪些 app，認的是簽名鑰匙的指紋。**指紋對不上，app 照樣能用，只是上方多一條網址列。**

現在裡面只有一把試用鑰匙的指紋。那把鑰匙簽完試用檔就刪掉了，不會再簽出別的 app。有了自己的鑰匙後，把指紋換成新的，改這裡和 `.well-known/assetlinks.json` 就好。指紋是公開資料，可以貼給別人；鑰匙檔和密碼不行。

## 做自己的鑰匙和檔案

1. 在電腦上裝 [Android Studio](https://developer.android.com/studio)，打開這個 `android` 資料夾，等它準備好。第一次會要你同意 Android SDK 的條款。
2. 選 **Build → Generate Signed App Bundle or APK**。要上架選 App Bundle，要直接裝選 APK。
3. 在 Key store path 下面按 **Create new**，選一個這個資料夾以外的地方存檔，設密碼。（[官方步驟](https://developer.android.com/studio/publish/app-signing)）
4. 變體選 **release**，按 **Create**。

**鑰匙檔和密碼要自己備份，也不要放進這個公開的儲存庫。** 直接發 APK 的話，丟了鑰匙就不能再更新同一個 app。上架 Google Play 的話，簽給使用者的鑰匙由 Google 保管，你手上的是上傳用的，丟了可以[申請重設](https://support.google.com/googleplay/android-developer/answer/9842756?hl=en)。

指紋在哪裡看：

- **上架 Google Play：** 用 Play Console「應用程式簽署」頁面列出的 SHA-256，不是自己那把上傳鑰匙的。
- **直接發 APK：** 在 Android Studio 的終端機執行下面這行，找 `SHA256` 那一列。

```bash
keytool -list -v -keystore 你的鑰匙檔.jks
```

## 上架 Google Play

1. [註冊開發者帳號](https://support.google.com/googleplay/android-developer/answer/6112435?hl=en)：年滿 18 歲，一次付 25 美元，可能要上傳證件。合約和付款要本人來。
2. **先做封閉測試：** 2023 年 11 月 13 日以後開的個人帳號，要有[至少 12 個人連續參加 14 天](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en)才能申請公開。中途退出的人不算。
3. **隱私權政策是必填的，** 不收集資料的 app 也一樣，商店頁和 app 裡[都要有連結](https://support.google.com/googleplay/android-developer/answer/10144311?hl=en)。網站現在還沒有這一頁。
4. 填[資料安全表](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en)：網站會存訪客主動送出的錯誤回報、短網址的行程和投稿，不能填「什麼都不收集」。
5. 目標版本要是 [Android 16（API 36）](https://developer.android.com/google/play/requirements/target-sdk)，這裡已經是。這條線每年會往上調。

商店頁的圖不要用吉卜力的劇照；用到地圖畫面時要留著地圖的版權字。

## 不經過商店

Google 從 2026 年 9 月 30 日起分批要求開發者驗證身分，[2027 年推到全世界](https://support.google.com/android-developer-console/answer/16561738?hl=en)。官方沒有說是幾月。到時候沒驗證的 app 仍然能裝，但要多走一段[進階流程](https://developer.android.com/developer-verification)。

只給朋友用的話，可以開[有限發布帳號](https://developer.android.com/developer-verification/guides/limited-distribution)：免費，不用證件，最多 50 支手機，不能營利。

## 檢查

- 每次改到這個資料夾，GitHub 會自動建置，再到模擬的 Android 16 手機上試一遍（`.github/workflows/android.yml`、`android/try.mjs`）。檔案和畫面在該次執行的頁面下載，那裡的檔案沒有正式簽名。
- 試的內容：打開 app、確認上方沒有網址列、關掉歡迎卡、從連結打開行程、打開卡片，用「返回」鍵一層一層關回地圖，都關了再按一次才離開。
- 模擬手機連不到正式網站的 `assetlinks.json`，所以試用時是直接告訴 Chrome 網站認得這個 app。**上線後網址列有沒有消失，要在真的手機上看。**
- **還沒在真的手機上試過。** 沒有 Chrome 的手機、三星瀏覽器和 Firefox 也沒有試。
- 更新時改兩個地方：`app/build.gradle.kts` 裡的元件版本，和 `build.gradle.kts`、`gradle/wrapper` 裡的工具版本。上架的檔案每次要把 `versionCode` 加一。
