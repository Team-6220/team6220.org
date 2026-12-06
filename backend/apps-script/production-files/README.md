# Production files (Apps Script)

The STL, STEP and toolpath files for Production parts are kept in one Google Drive folder, not on the website. This is its own Apps Script
project, separate from the Business Files one: its own folder, its own secret, its own web address. The website's server is the only thing
that talks to it: it checks who the member is (Design or Manufacturing), then asks the script to put a file in the folder or hand one back.

## Set it up (once)

1. Make a folder in Drive on the account that should own the files, for example "6220 Production files". Copy the long part of its address:
   that is the folder ID.
2. Make the script, signed in as that same account, from the repo's root folder:
   ```
   pnpm clasp create-script --type standalone --title "6220 Production Files" --rootDir backend/apps-script/production-files
   pnpm clasp -P backend/apps-script/production-files push
   ```
   (Or open script.google.com, make a new project, and paste `Code.gs` and `appsscript.json`.)
3. Run `authorize` once from the editor and allow what it asks for.
4. In Project Settings > Script Properties add `FILES_SECRET` (20 or more random characters) and `ROOT_FOLDER_ID` (the folder ID).
5. Deploy > New deployment > Web app: Execute as **Me**, Who has access **Anyone**. Copy the web app address.
6. In Wix (the site's Secrets Manager) add `PRODUCTION_FILES_URL` (that address) and `PRODUCTION_FILES_SECRET` (the same value as `FILES_SECRET`).

Until step 6 is done, uploading a file in Production says uploads aren't set up yet (pasting a link still works) and everything else works.
Each person's uploads go in a folder with their name. Opening a file goes through the website, so nothing in Drive is public.
