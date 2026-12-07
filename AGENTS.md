# X DOMINO release workflow

Treat the owner's “انشر” or “نفذ” as a request to release the approved change across the live website, the downloadable Android APK, and GitHub origin/main. Follow any narrower scope in the current request.

1. Build the Android APK from the same game source as the website. Increment both Android version fields for a release and verify the signer against the currently distributed APK. Keep the existing package name and signing key.
2. Run the Android bridge tests and the web build and tests. Commit the source and signed APK, then push to GitHub origin/main.
3. Deploy the same source and APK to play.x-domino.com. Apply any required migration to the database serving the domain and verify the changed endpoint and the APK download URL. Check the downloaded APK against the locally signed file.
4. Report the website version, Android version and GitHub commit. The app update ships through the website APK download.
