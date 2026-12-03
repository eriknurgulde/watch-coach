# Watch Coach widget (Scriptable)

Shows today's recovery ring, strain, sleep, steps and your next to-do. It refreshes by itself about every 15 minutes (iOS decides the exact timing).

## Set up (about 3 minutes)
1. Install **Scriptable** from the App Store (free, by Simon Støvring).
2. On the iPhone, open **https://YOUR-PROJECT.pages.dev/widget.txt** in Safari. Tap and hold the text → **Select All** → **Copy**.
3. In **Scriptable**, tap **+** (top right) and paste the code. (To update later: open the script, select all, delete, paste the new copy.) Tap the title at the top and rename it **Watch Coach**. Tap **Done**.
4. Tap the **Watch Coach** script once to run it. It asks for your **sync key**: in Watch Coach open **Settings → Sync key → eye icon**, copy it and paste it. You'll see a preview of the widget.
5. Go to the Home Screen, long-press an empty spot → **Edit** → **Add Widget** → **Scriptable** → choose **Small**, **Medium** or **Large** (Large is the full 4×4 dashboard) → **Add Widget**.
6. Long-press the new widget → **Edit Widget** → **Script** → **Watch Coach**. Set **When Interacting** to **Open URL**.

**Lock Screen:** long-press the Lock Screen → **Customise** → **Lock Screen** → tap the widget row → **Scriptable** → pick the round one (recovery ring) or the rectangle. Then tap it and choose the **Watch Coach** script.

## Notes
- Tapping the widget opens Watch Coach in **Safari**. iPhone doesn't let widgets open a Home Screen web app directly.
- The numbers come from the same scoring as the app, worked out on your server after each sync.
- To change the key later: tap the script in Scriptable and choose **Change sync key**.
