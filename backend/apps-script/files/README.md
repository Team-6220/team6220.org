# 6220 Files (Apps Script)

The team's general file store, on the programming account (programming@team6220.org). Files are kept in Google Drive, not on the website.
The website's server is the only thing that talks to this script: it checks who the member is, then asks the script to put a file in a folder or
hand one back. Each kind of file is an **area** with its own Drive folder. Today there is one, `production` (STL, STEP and toolpath files for
Production parts). The media gallery and the site manager can add `media` later: a line in `AREAS` in `Code.gs`, a Script Property, and a word in the server.

Separate from the others on purpose: the [ops timer](../ops-timer/README.md) is an unattended clock and should not hold file access, and the
[Business files](../biz-files/README.md) script sends email as the business account.

## Set it up (once, signed in as the programming account)

1. In Drive make a folder for Production's files, for example "6220 Production files". Copy the long part of its address: the folder ID.
2. Make the script, from the repo's root folder:
   ```
   pnpm clasp create-script --type standalone --title "6220 Files" --rootDir backend/apps-script/files
   pnpm clasp -P backend/apps-script/files push
   ```
   (Or open script.google.com, make a new project, and paste `Code.gs` and `appsscript.json`.)
3. Run `authorize` once from the editor and allow what it asks for.
4. Project Settings > Script Properties: add `FILES_SECRET` (20 or more random characters) and `FOLDER_PRODUCTION` (the folder ID).
5. Deploy > New deployment > Web app: Execute as **Me**, Who has access **Anyone**. Copy the web app address.
6. In Wix (the site's Secrets Manager) add `TEAM_FILES_URL` (that address) and `TEAM_FILES_SECRET` (the same value as `FILES_SECRET`).

Until step 6 is done, uploading a file in Production says uploads aren't set up yet (pasting a link still works) and everything else works.
Each person's uploads go in a folder with their name. Opening a file goes through the website, so nothing in Drive is public.
