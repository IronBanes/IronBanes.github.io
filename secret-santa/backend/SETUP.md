# Secret Santa setup

One-time setup, about 10 minutes.

## 1. Create the backend

1. Create a blank Google Sheet. **Don't share it**: it holds everyone's private links.
2. Choose **Extensions > Apps Script**. Replace everything there with the contents of `Code.gs` and save.
3. Reload the sheet. A **Secret Santa** menu appears.
4. Run **Secret Santa > 1. Set up sheet**. Google asks for permission the first time. Because this is your own unverified script, you may need **Advanced > Go to project**. If setup didn't finish, run it again.

## 2. Connect it to the website

1. In Apps Script choose **Deploy > New deployment > Web app**.
2. Set **Execute as: Me** and **Who has access: Anyone** (not "Anyone with Google account"), then deploy.
3. Copy the web app URL (it ends in `/exec`) into `secret-santa/config.js`, then commit and push.

If you edit `Code.gs` later, use **Deploy > Manage deployments > Edit > New version** so the URL stays the same.

## 3. Run the draw

1. Add one name per row on the **People** tab.
2. On **Settings**, fill in the event name, date and budget. Blank ones are hidden.
3. Optional: set **Use exclusions?** to YES and list names in the "Can't draw" column, separated by commas. Exclusions work both ways. Set it back to NO to ignore them.
4. Run **Secret Santa > 2. Make links and check list**. Run it again after any change to the list.
5. Set **Drawing open?** to YES and send each person their own link.

## Good to know

- The sheet shows who has drawn, never whom. The matches are in Script Properties, so as owner you could dig them out or open someone's link, but you won't see them by accident.
- Finish the list and exclusions before opening the draw. Someone added after everyone has drawn can't be matched without starting over.
- Removing a name cancels any draw involving that person, and whoever had drawn them draws again.
- **Start over** erases all draws but keeps the links and wishlists.
- Everyone can add up to three wishlist ideas from their own link, even before drawing opens. Only the person who draws them sees the ideas. Like the matches, wishlists are kept in Script Properties, not the sheet.
