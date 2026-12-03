# iPhone setup

Dashboard: **https://YOUR-PROJECT.pages.dev/**
How it works: Huawei Health → Apple Health → **Sync Watch** shortcut (runs by itself when you open or close Huawei Health) → your private Cloudflare database → the **Watch Coach** app loads it automatically.

You need your **sync key**: it's in `watch-coach/data/sync-key.txt` on the laptop. Send it to yourself once (e.g. Telegram → Saved Messages) and copy it on the phone. **Never share it or screenshot it.** Anyone with the key can read your data. If it leaks, ask Claude to rotate it.

---

## 1. One-time iPhone settings
- **Settings → Apps → Shortcuts → Advanced → Allow Sharing Large Amounts of Data → on** (otherwise iPhone blocks the sync with "trying to share N Health items").
- **Settings → General → Background App Refresh → Huawei Health → on** (lets Huawei push data to Apple Health more often).
- In **Huawei Health**: Me → Settings → Data sharing and authorization → **Health** → turn on everything, **including Workouts**. On the watch settings: **continuous heart rate** and **TruSleep** on.

## 2. The "Sync Watch" shortcut
Keep the part you already built:

0. **Ask the server where to start** (add these three actions at the very top):
   - **Get Contents of URL** `https://YOUR-PROJECT.pages.dev/api/since`, Method **GET**, Header `Authorization` = `Bearer ` + your sync key (same as step 7).
   - **Get Dates from Input** → the *Contents of URL*.
   - **Set Variable** `Since` → the *Dates*.
1. **Find Health Samples** Heart Rate, **End Date is after `Since`** (tap the date field, pick the `Since` variable) → **Add to Variable** `Samples`
2. **Find Health Samples** Resting Heart Rate, last **7** days → **Add to Variable** `Samples`
3. **Find Health Samples** Sleep, last **3** days → **Add to Variable** `Samples`
4. **Find Health Samples** Steps, **End Date is after `Since`**, Group by **None** → **Add to Variable** `Samples`
   (Not "Day": grouping adds the iPhone's own copy of your steps to the watch's and drops the source, so steps came out about double. Ungrouped samples keep their source, and the app counts only HUAWEI Health.)
   (Why `Since`: the Repeat in step 5 handles one sample at a time, and a background automation only gets a short time. Sending a whole day (~800 samples, almost all already on the server) made "Sync On Open took too long to run". `Since` is just before the newest reading the server already has, so each sync sends only what's new: usually tens of lines. After a long gap it reaches back at most 2 days.)
5. **Repeat with Each** `Samples` → **Text** `Type|Start Date|End Date|Value|Source` (blue bubbles; both dates Custom `yyMMddHHmm`) → **End Repeat**
6. **Combine Text**: Repeat Results with **New Lines**

### 2a. Workouts: nothing to add
Shortcuts on your iPhone can't read workouts (there's no **Find Workouts**, and **Workouts** isn't in Find Health Samples). That's fine: the app uses the times you tap **Start** and **Finish** on a session, plus the heart rate the watch records during it. If you already added workout actions, delete them (swipe left on each one, or tap its ✕), so the shortcut is back to steps 1–8.

7. **Get Contents of URL**
   - URL: `https://YOUR-PROJECT.pages.dev/api/ingest?format=text`
   - Tap **Show More** → Method: **POST**
   - **Headers** → Add new header: Key `Authorization`, Value `Bearer ` followed by your sync key (one space after Bearer)
   - **Request Body**: **File** → the blue **Combined Text** bubble (from step 6).
8. **Show Notification**: the *Contents of URL* (you'll see e.g. "Synced 412 new readings", so you know it worked)

## 3. Record your workouts on the watch
Start a workout on the watch for every session. Then it measures your heart rate many times a minute instead of about every 10 minutes, and your strain, heart-rate zones and review are accurate.

- **Every gym session:** on the Watch Fit 4 start a workout → **Strength** (called "Strength training" on some versions). Stop it when you finish.
- **Badminton:** start **Badminton**. If it's missing from the list, use **Other**.
- Start it before the first set. Stop it after the last. Don't forget to stop it.
- In **Huawei Health → Me → Settings → Data sharing and authorization → Health**, check **Workouts** is on. If it's off, nothing reaches Apple Health.

## 4. The automations
Shortcuts → **Automation** → **+** → **App**.

**Automation 1 (keep it as a backup, already done if you set it up before):**
**Huawei Health** → **Is Closed** → **Run Immediately** → **Sync Watch**.

**Automation 2 (new, the main one):**
1. Shortcuts → **Automation** → **+** → **App**.
2. Tap **Choose** next to App → pick **Huawei Health**.
3. Tick **Is Opened** (untick **Is Closed**). Tap **Next**.
4. Tap **New Blank Automation**. Add the action **Wait** and set it to `10` seconds (the wait counts toward iOS's time limit for automations).
5. Under it, add the action **Run Shortcut** and choose **Sync Watch**.
6. Tap **Next**. Choose **Run Immediately**. Turn **Notify When Run** off. Tap **Done**.

Why: when you open Huawei Health it pulls data from the watch. 10 seconds later the shortcut syncs, and you see the "Synced…" notification while you're still inside Huawei Health. Running twice is harmless: the server ignores duplicates.

## 5. The Watch Coach app
- Safari → open the dashboard link → Share → **Add to Home Screen** (Open as Web App on). If you already have the icon, keep it.
- Open it → **Settings** → paste your **Sync key** → Save. It loads your full history.

**Daily routine:** open Huawei Health, let it sync, swipe away. That's it. Open Watch Coach whenever you like; it updates by itself and shows "Synced X min ago".

The **Ask Coach** shortcut isn't needed anymore (the AI now answers inside the app). You can delete it.

## 6. Using the app
**Evening check-in (Today tab, about 15 seconds).** A card asks:
- **Water:** tap **+250 ml** for each glass.
- **Protein:** tap **+20 g**, or tap **Meal photo**. The AI guesses protein and calories from the photo, and you confirm or fix the numbers.
- **Yes/no questions:** caffeine after 14:00, alcohol, screens in bed, late heavy meal, stressful day.
- **Soreness** and **mood**, each 1 to 5.
- An optional note.

The **Fuel** tip on Today shows a **target**, plus what you logged if you did the check-in. It is not a measurement of what you drank or ate. The protein target is **2 g per kg of body weight** (good for building muscle), so put your real weight and height in **Settings** (⚙︎ → Weight, Height) and update the weight now and then.

**What affects your recovery (Trends tab).** After you have at least 3 "yes" days and 3 "no" days for a habit, a card shows how that habit changes your next-morning recovery.

**Workouts tab: plan, do, review.**
1. **Plan:** today's session is adapted to your recovery. **Green:** full session, try a bit more weight. **Yellow:** normal. **Red:** about half the sets, or mobility.
2. **Do:** tap **Start session**. For each set log weight, reps and RPE with the big buttons. A rest timer runs between sets. Tap **Finish** at the end.
3. **Review:** after you tap **Finish** and the watch syncs, the session gets a review from the heart rate between your Start and Finish taps: strain, average and max heart rate, minutes in each heart-rate zone, and how far your heart rate dropped after 1 minute. Then rate the session **1 to 10**.
4. **Progress:** charts for your lifts over time.
5. **Plan next week with AI:** the AI adjusts next week's loads from what you actually did.

**Exams:** the exam block from **14 Dec** is a lighter maintenance week or two, so you keep strength without wrecking your recovery.

## Privacy
- Your data lives in a database in **your own** Cloudflare account, behind your secret key, over HTTPS.
- Settings → **Delete all my cloud data** wipes it permanently.

## If something doesn't work
- **Notification says "unauthorized":** the header must be exactly `Bearer <key>` (capital B, one space).
- **"Not allowed" notification:** see step 1, first bullet.
- **App says "Sync key rejected":** re-paste the key in Settings.
- **Heart rate/sleep missing but steps present:** Huawei isn't sharing those with Apple Health. Check Apple **Health → Browse → Heart / Sleep** for today's data from Huawei Health, and the Huawei sharing settings in step 1.
- **Session review says "waiting for heart rate":** open Huawei Health so the watch syncs, then pull down in the app. Start the watch workout before your first set, so heart rate is measured often.
- **"Sync On Open took too long to run" / shortcut stuck on "Repeat with each item":** too many samples. Heart Rate and Steps must use **End Date is after `Since`** (steps 0, 1 and 4), and the automation's Wait should be 10 seconds at most.
- **Meal photo says the AI is busy:** try again in a few minutes, or just tap **+20 g** for protein.
