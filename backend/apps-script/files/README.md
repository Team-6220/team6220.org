# 6220 Files (Apps Script)

The website's general file store, on the programming account (programming@team6220.org). Uploads are kept in Google Drive, not on the website.
The website's server is the only thing that talks to this script: it checks who the member is, then asks the script to put a file away or hand
one back. Everything lives under one Drive folder (`FILES_FOLDER`). Each kind of file is an **area**, a folder of its own inside it, and then a
folder for each person who uploads. Today there is one area, `production` (STL, STEP and toolpath files for Production parts). The media gallery and
the site manager add theirs later: a word in `AREAS` in `Code.gs` and in the server.

Separate from the others on purpose: the [ops timer](../ops-timer/README.md) is an unattended clock and should not hold file access, and the
[Business files](../biz-files/README.md) script sends email as the business account.

## Set it up (once, signed in as the programming account, no command line)

1. In Drive: New > New folder, for example "6220 Website files". Open it and copy the long part of the address after `/folders/`.
2. Go to script.google.com > New project, rename it "6220 Files", and paste `Code.gs` over what is there. Save.
3. Pick the function `authorize` and press Run. Allow what Google asks ("Advanced > Go to 6220 Files (unsafe) > Allow": it is your own script).
4. Project Settings (the gear) > Script Properties: add `FILES_FOLDER` (the folder ID) and `FILES_SECRET` (20 or more random characters). Save.
5. Deploy > New deployment > Web app: Execute as **Me**, Who has access **Anyone**. Copy the web app address. Opening it should say the helper is running.
6. In Wix (the site's Secrets Manager) add `TEAM_FILES_URL` (that address) and `TEAM_FILES_SECRET` (the same value as `FILES_SECRET`).

To change the code later: Deploy > Manage deployments > pencil > Version: New version > Deploy (the address stays the same).

Until step 6 is done, uploading a file in Production says uploads aren't set up yet (pasting a link still works) and everything else works.
Opening a file goes through the website, so nothing in Drive is public.
