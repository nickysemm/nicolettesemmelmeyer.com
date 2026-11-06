"""Apply the prepared NS Creative update from an authenticated GitHub Codespace."""
from pathlib import Path
import hashlib
import re
import shutil
import subprocess
import sys

def git(*args, check=True):
    return subprocess.run(['git', *args], check=check, capture_output=True, text=True)

def stop(message):
    raise SystemExit(message)

bundle = Path(__file__).resolve().parent
try:
    root = Path(git('rev-parse', '--show-toplevel').stdout.strip())
    remote = git('remote', 'get-url', 'origin').stdout.strip()
except subprocess.CalledProcessError:
    stop('Open a terminal in your website repository, then run this script again.')
if not re.search(r'github\.com[:/]nickysemm/nicolettesemmelmeyer\.com(?:\.git)?/?$', remote, re.I):
    stop('This is not the expected nickysemm/nicolettesemmelmeyer.com repository. No changes made.')
if git('branch', '--show-current').stdout.strip() != 'main':
    stop('Switch to your website main branch before applying this update. No changes made.')
paths = ['index.html', 'about.html', 'images/headshot.png']
if git('status', '--porcelain', '--', *paths).stdout.strip():
    stop('One of the three target files has uncommitted edits. Commit or save those edits before applying this update. No changes made.')
if git('diff', '--cached', '--name-only').stdout.strip():
    stop('Other changes are staged. Commit or unstage those changes before applying this update. No changes made.')

index_path, about_path = root/'index.html', root/'about.html'
index = index_path.read_text(encoding='utf-8')
about = about_path.read_text(encoding='utf-8')
css = (bundle/'home-personality.css').read_text(encoding='utf-8')
artwork = (bundle/'hero-artwork.html').read_text(encoding='utf-8')
testimonials = (bundle/'testimonial-section.html').read_text(encoding='utf-8')
photo = bundle/'headshot.png'
if hashlib.sha256(photo.read_bytes()).hexdigest() != '8ecd9b1c4d87b23f69a9449c56e410cf3dacb3f9ed110e7ebd720d056e9554d9':
    stop('The supplied portrait does not match the verified mint arch file. No changes made.')

if 'id="home-personality-styles"' in index:
    index = re.sub(r'<style id="home-personality-styles">.*?</style>', lambda _: '<style id="home-personality-styles">'+css+'</style>', index, count=1, flags=re.S)
elif 'hero-artwork' in index:
    # Upgrade the earlier overlay stylesheet rather than duplicating it.
    index, count = re.subn(r'<style>\s*/\* Layer the portrait.*?</style>', lambda _: '<style id="home-personality-styles">'+css+'</style>', index, count=1, flags=re.S)
    if count != 1:
        stop('The existing home artwork styles differ from the expected layout. No changes made.')
else:
    if index.count('</head>') != 1:
        stop('Could not find the home page head. No changes made.')
    index = index.replace('</head>', '<style id="home-personality-styles">'+css+'</style>\n</head>', 1)

if '<div class="hero-artwork">' not in index:
    index, count = re.subn(r'      <div class="hero-logo-box">\s*<img\b[^>]*class="hero-logo"[^>]*>\s*</div>', lambda _: artwork, index, count=1)
    if count != 1:
        stop('The home hero differs from the expected layout. No changes made.')
if '<section class="testimonial-section"' not in index:
    index, count = re.subn(r'(?=<section class="bottom-cta">)', lambda _: testimonials+'\n', index, count=1)
    if count != 1:
        stop('Could not find the final contact section. No changes made.')
portrait_tag = '<img src="images/headshot.png" alt="Nicolette Semmelmeyer portrait in a mint arch with pink sparkles" class="about-img" width="2000" height="2500" style="height: auto; aspect-ratio: auto; object-fit: contain; border: 0; border-radius: 0;" decoding="async">'
about, count = re.subn(r'<img\b(?=[^>]*\bsrc="images/headshot\.png")(?=[^>]*\bclass="about-img")[^>]*>', lambda _: portrait_tag, about, count=1)
if count != 1:
    stop('Could not find the existing About portrait. No changes made.')

# All preflight checks finish before any tracked file is changed.
index_path.write_text(index, encoding='utf-8')
about_path.write_text(about, encoding='utf-8')
shutil.copyfile(photo, root/'images/headshot.png')
git('diff', '--check', '--', *paths)
if not git('status', '--porcelain', '--', *paths).stdout.strip():
    print('This update is already applied. Nothing to commit.')
    sys.exit(0)
git('add', '--', *paths)
if git('diff', '--cached', '--name-only').stdout.splitlines() != sorted(paths):
    stop('Other files are staged. Your update is prepared, but nothing was committed. Review Source Control before committing.')
git('commit', '-m', 'Layer mint arch portrait over home logo and stage testimonial drafts')
sha = git('rev-parse', '--short', 'HEAD').stdout.strip()
push = git('push', 'origin', 'main', check=False)
if push.returncode:
    print(f'Created local commit {sha}. Push did not complete; your changes are saved.')
    print('Use Source Control > Sync Changes, or run git push origin main after checking the error below.')
    print(push.stderr)
    sys.exit(1)
print(f'Published commit {sha} to nickysemm/nicolettesemmelmeyer.com main.')
print('The mint arch portrait and home overlay are included. Testimonial drafts remain hidden pending client approval.')
