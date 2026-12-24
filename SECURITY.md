# Security

## Report a problem

Please don't open a public issue. In this repository, open **Security** and choose **Report a vulnerability**, or write to hello@booksark.space. Say which version you use, what could happen and how to see it.

Fixes go into the latest release.

## What the plugin does with your notes

- It reads a note or a folder only when you export it, with the notes and pictures that are embedded in it.
- It writes one new file, the EPUB, into your vault. It never changes or replaces a file.
- It makes no network requests and collects nothing.
- Scripts, event handlers and frames in your notes don't get into the book. Drawings (SVG) are written again without anything that could load something.

## Check a release

GitHub Actions builds each release from a tagged commit and signs `main.js` and `manifest.json` with an [attestation](https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations). To check a file you downloaded:

```bash
gh attestation verify main.js --repo noah-tran/booksark-obsidian
```

The code isn't minified, so you can read `main.js` and compare it with the source.
