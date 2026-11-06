# Apply through your GitHub Codespace

1. Upload home-photo-testimonials-update.zip into the website repository using the Codespace Explorer.
2. Open a Codespace terminal in the repository and run:

    python3 -m zipfile -e home-photo-testimonials-update.zip /tmp/ns-creative-update
    python3 /tmp/ns-creative-update/apply_update.py

The script verifies the repository and main branch, refuses to overwrite uncommitted target-file edits, updates only index.html, about.html, and images/headshot.png, then commits and pushes those three files using the Codespace's existing GitHub login. No passwords or tokens need to be pasted.

The mint arch portrait appears on About and tilted over the home arch logo. Both exact testimonial drafts are staged before the final contact section, with approval-pending labels. They are hidden from the public page until Danielle and Adele approve the wording and attribution. The separate testimonial-review.html preview shows the pending draft layout.

If push fails, the local commit remains saved and the script reports the error. Do not repeatedly rerun or overwrite files; use Source Control to review the saved change and sync it.
