# Adrian Gaut Portfolio

An Astro photography portfolio with an interactive WebGL gallery, React Three
Fiber, smooth infinite scrolling, and a Git-backed Sveltia CMS.

## Requirements

- Node.js 20.19 or newer
- npm

## Run locally

```sh
npm install
npm run dev
```

Astro prints the local site URL in the terminal, usually
`http://localhost:4321`. The CMS is available at `/admin/`.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Optimize changed uploads, then start Astro's development server. |
| `npm run build` | Optimize changed uploads, then create the production site in `dist/`. |
| `npm run preview` | Preview the completed production build locally. |
| `npm run optimize:images` | Generate the optimized AVIF gallery images without running Astro. |

## Content management

Sveltia CMS is configured in `public/admin/config.yml` and stores content as
files in the Git repository. Changes made in the CMS are committed to the
`main` branch and should trigger a new site deployment.

### GitHub sign-in

The CMS uses `https://cms-auth.agaut.com` for GitHub authentication. This is a
separate Cloudflare Worker; publishing the Astro site does not deploy it.
Complete the account setup before using **Sign In with GitHub**:

1. Deploy the official [Sveltia CMS Authenticator](https://github.com/sveltia/sveltia-cms-auth)
   using its Cloudflare deployment workflow.
2. In the Worker's **Settings → Domains & Routes**, add `cms-auth.agaut.com`
   as a Custom Domain (requires the `agaut.com` zone in that Cloudflare account).
3. Register a [GitHub App](https://github.com/organizations/seegodesign/settings/apps/new)
   for the repository owner. Use `https://www.agaut.com` as its homepage and
   `https://cms-auth.agaut.com/callback` as its callback URL. Disable webhooks,
   keep user token expiration enabled, and grant repository **Contents** and
   **Pull requests** read/write access. Metadata read access is automatic.
4. Install the app on **only** `seegodesign/a.gaut`.
5. Set these Worker runtime variables, then deploy the Worker:

   | Variable | Value |
   | --- | --- |
   | `GITHUB_CLIENT_ID` | The GitHub App's Client ID (not its App ID). |
   | `GITHUB_CLIENT_SECRET` | A generated client secret; store as a Cloudflare secret. |
   | `ALLOWED_DOMAINS` | `www.agaut.com,agaut.com` |

6. Deploy this site, open `https://www.agaut.com/admin/`, and sign in with GitHub.
   Each editor needs repository write access; signing in does not grant it.

The CMS config fixes `site_domain` to `www.agaut.com` so local development can
use the same provider. The authenticator still checks the actual browser
origin: to enable local sign-in, temporarily add `localhost` to its
`ALLOWED_DOMAINS`. Add exact preview hostnames if editors need preview access.
If you choose another authentication hostname, update `backend.base_url` and
the GitHub App callback URL together. Never put the client secret in the CMS
config, `public/`, or committed files.

Verify the completed setup by signing in, loading Stories, and saving an
intended content edit. Confirm the commit appears on `main` and Cloudflare
rebuilds the site. See the [official GitHub backend guide](https://sveltiacms.app/en/docs/backends/github)
for authentication details.

CMS content is split by responsibility:

- `src/content/site.json`: site title, optional homepage headline, gallery
  subhead and its animation setting, title loading indicator mask, and Instagram
  URL. The title mask defaults to enabled; disabling it shows the title in black
  immediately while gallery photos continue loading normally.
- `src/content/appearance.json`: site-wide Google Font selection plus shared
  background gradient colors and opacity.
- `src/content/stories/*.json`: one document per story, including title, stable
  slug, description, Date, Publisher, Designer, Client, cover image, and ordered
  gallery images stored as an ordered array of upload paths.
- `src/content/gallery/*.json`: separate gallery settings documents for layout
  and ordering (`layout.json`), scrolling (`scrolling.json`), photo motion
  (`photo-motion.json`), depth and focus (`depth-focus.json`), and the story
  viewer (`story-viewer.json`). Camera Entrance Animation in Layout & Ordering
  starts the camera far away, quickly fades in preloaded photos, then eases toward
  the gallery. It defaults to enabled, plays once, and skips movement for reduced
  motion and direct story links. Turning it off retains the standard photo reveal.
  Floating Photo Effect controls
  ambient drift; Photo Hover Effect independently enlarges photos with a fixed
  hover lift and adds no drift. Both
  respect reduced-motion preferences. Lighten Photos on Hover independently
  brightens carousel covers, with an instant change when reduced motion is enabled.
  Story Title on Hover independently shows a centered light title over a dark
  overlay on carousel covers. It defaults to enabled and changes instantly with
  reduced motion.
  On mobile (900px and below), the first tap smoothly centers the cover, then
  fades in its title overlay
  (centering is skipped when the tapped cover is within 50 screen pixels of center)
  and “Tap again to view story”; a second tap on that cover opens the story.
  Tapping another cover switches the preview. Swiping or tapping empty space
  dismisses it. Auto-scroll pauses while a preview is visible. This mobile
  preview remains available when desktop Story Title on Hover is disabled.
  Mobile canvas resolution follows device pixel density up to 2× for sharper
  titles and tap hints on high-density screens.
- `src/content/seo-social.json`: search metadata and social sharing image.
- `src/content/contact.json`: representation and contact-page details.
- `src/content/about.json`: About page heading, biography, bio photo and alt
  text, and search description. The photo appears on the left with text on the
  right; on phones the photo appears above the text. Separate biography
  paragraphs with a blank line. Replace the initial placeholder using Bio Photo
  in the CMS; uploaded photos use the generated AVIF version.

In Sveltia, Site Identity, Appearance, Search & Sharing, About Page, and Contact Page are singleton
pages. Stories is an entry collection: create a story, choose its cover, add
credits, and upload or select multiple gallery images at once. Drag the selected
images to arrange them. The Gallery Settings collection has five separate pages:
Layout & Ordering, Scrolling, Photo Motion, Depth & Focus, and Story Viewer.
Depth of Field and Scroll Motion Blur remain independently controllable.

Scrolling has separate **Auto-Scroll** toggles and **Auto-Scroll Speed** settings
for desktop (above 900px) and mobile (900px and below), stored as
`enableAutoScrollDesktop`, `autoScrollSpeedDesktop`, `enableAutoScrollMobile`,
and `autoScrollSpeedMobile` in `scrolling.json`. Speeds range from 5 to 200 pixels
per second. Older documents fall back to their shared `enableAutoScroll` and
`autoScrollSpeed` values. Manual swipe and inertia behavior stays the same.

The mobile homepage tracks raw finger distance directly, without a swipe
multiplier or easing while the finger is down. In flat mode, one screen pixel
of finger travel moves the photos one pixel. In 3D mode, the touched photo is
the reference depth; other depth lanes retain perspective parallax. Momentum
starts only after release, and touching again stops it immediately.
That stopping tap does not preview, center, or open a cover; tap again to select.

**Story Swipe Sensitivity — Mobile** (`mobileSwipeSensitivity` in `scrolling.json`)
controls the optional mobile story carousel only. It ranges from 0.05 to 2 and
defaults to 0.35. Higher values move farther per swipe.

**Photo Carousel — Mobile** (`enableMobileStoryCarousel` in `story-viewer.json`)
switches story photos to a continuous horizontal carousel at 900px and below.
It defaults to enabled, including for older documents, and shares the homepage's
release inertia. Swipe distance is converted from the homepage's 3D camera
scale into screen pixels, so the same sensitivity produces comparable visible
travel. Dragging follows the finger immediately, then uses the shared release
decay. Thumbnails, arrow keys, and taps
scroll to photos instead of crossfading. Full-size images load near the current
photo, and reduced-motion visitors skip the animated movement. Turn it off to
restore swipe-to-crossfade navigation. Desktop keeps the existing crossfades.

Drag stories in the collection's reorder mode to curate the homepage order;
Sveltia saves an `order` value in each story. **Randomize Story Order** shuffles
homepage covers only. Each story's image list always retains its curated order.
The `randomizePhotoOrder` setting is stored in `src/content/gallery/layout.json`.

**3D Carousel — Desktop** (`enable3DCarouselDesktop`) and **3D Carousel — Mobile**
(`enable3DCarouselMobile`) independently choose the carousel layout in Layout &
Ordering. Both default to enabled, including when absent from older documents.
Mobile applies at 900px and below; desktop applies above 900px. Turn either off
for a single centered row with equal photo heights and no depth offsets, floating,
hover lift, depth darkening, or depth of field. Original aspect ratios, hover
titles and lightening, entrance animation, edge fade, and scroll motion blur still
follow their own settings. Both layouts share the same swipe, drag, keyboard,
auto-scroll, and inertia behavior.

**Use Original Photo Aspect Ratio** shows homepage covers in their original
proportions while keeping each depth lane's photo height and adjusting horizontal
spacing to fit. It defaults to off (`useOriginalPhotoAspectRatio: false` in `layout.json`), retaining
the fixed portrait frame. Photo dimensions are read at build time, so this setting
preserves lazy texture loading and does not change images inside an opened story.

Date is stored as `YYYY-MM-DD`; Date, Publisher, Designer, Client, and description
are optional. Image alt text is generated from the story title and its one-based
gallery position, for example `Hotel Sacher, photograph 2`. Cover alt text uses
its gallery position, or photograph 1 if it is not in the gallery. There are no
per-image description or caption fields. A cover appears inside the
story only when it is also included in that story's image list. Slugs must be
unique, lowercase, and hyphen-separated; keep them stable when editing titles.

Every story has a public URL at `/stories/<slug>/`. Astro generates each story
route during the build, including its title, canonical URL, and social preview.
Opening a cover navigates with Astro's client router;
the React island persists so the WebGL canvas, gallery position, and loaded
textures survive. Back and Forward synchronize the viewer with the current URL.
Closing a story returns to the index, preserving any active credit filter. Opening a shared URL or refreshing a story
opens that story directly. Renaming a slug changes its public URL.

The initial migration creates one story per former gallery image, preserving
image order. Story names are placeholders and credits are blank;
edit these and group images into their actual projects in the CMS. Original
uploads stay in the shared media library.

The Appearance page accepts any exact family name listed on Google Fonts. The
site loads that family through the Google Fonts CSS API and falls back to its
local sans-serif stack when the field is blank or the requested font is unavailable.

Original uploads must remain in `public/uploads`. Sveltia uses that directory
as its media library and saves paths such as `/uploads/photo.jpg` in the JSON.

### Image preprocessing

Before development and production builds, `scripts/optimize-images.mjs` creates
a quality-focused AVIF version of every CMS upload. Generated images are placed
in `public/optimized/uploads`, excluded from Git, and rebuilt as needed.

The source and generated files have different jobs:

```text
public/uploads/photo.jpg
    CMS-managed original

public/optimized/uploads/photo.jpg.avif
    Generated file delivered to the WebGL gallery
```

The originals are never changed or deleted by the optimizer. Only new or
modified source images are re-encoded during local builds. Generated files for
deleted originals are cleaned up automatically.

Current AVIF settings are defined near the top of
`scripts/optimize-images.mjs`: a 2400 px maximum edge, quality 60, and full
chroma sampling. Thumbnails use a 360 px maximum edge at quality 48 and are
saved beside the main derivative as `photo.jpg.thumb.avif`. The gallery uses the optimized URL, while the CMS and social
sharing metadata continue to use the original upload URL.

### Lazy texture loading

The browser does not download the entire gallery at once. `Scene.jsx` requests
textures near the current camera position and preloads a small distance ahead.
The story thumbnail grid uses separate 360 px AVIF derivatives, loaded lazily.
Only the selected story photograph is loaded at full size; the preceding image
remains visible until the next one has decoded. Reduced-motion visitors get
immediate image changes and no cover expansion.

Loaded textures stay cached for smooth return visits through the infinite loop,
and an image selected with the keyboard is requested immediately.

### Credit filters

Publisher, Designer, and Client credits in a story link to a filtered homepage.
A filter matches the full credit within its own field, ignoring case and extra
spaces. The homepage shows the selected credit, matching story count, and an
All stories link to clear the filter. Empty results are shown explicitly.

Filters are shareable query parameters such as `/?publisher=The+Local+Project`.
They remain in the URL when opening a story and returning to the index; refresh
and browser Back/Forward restore the same filter. Filtering compacts the layout
without recreating the WebGL canvas or disposing already loaded textures.
Existing credit fields remain plain text in the CMS; no migration is needed.

## Gallery controls

- Scroll, swipe, or trackpad horizontally to move through the gallery.
- Click and drag to scrub the gallery; a fast release throws it with momentum.
- Click or tap a cover to open its full-page story. The cover moves into the
  photograph area while metadata and the thumbnail grid appear beside it.
- On mobile (900px and below), swipe left on the main photograph for the next
  photo or right for the previous one. Vertical scrolling and pinch zoom remain
  available; a swipe advances once without triggering tap-to-advance.
- Select a thumbnail, click the main photograph, or use `Left Arrow`/`Right Arrow`
  to move through the story. Images scroll in the mobile carousel; desktop and
  mobile with Photo Carousel turned off crossfade after decoding.
- Press `Escape` or choose Index to return to the gallery at its previous position.
  On mobile, BACK fades out the story, then fades in the homepage carousel.
  Reduced-motion visitors return immediately.
- On desktop, thumbnails and metadata occupy a quarter of the layout; the main
  photograph occupies the remaining three quarters. On phones the photograph
  appears above the thumbnail grid and metadata.
- Story links are available to keyboard and screen-reader navigation without
  adding visible controls to the homepage.
- Outside the viewer, `Left Arrow`/`Right Arrow` selects a story cover.
- The viewer traps focus and pauses automatic gallery movement while open.
- When enabled in Gallery Settings → Scrolling, auto-scroll advances the gallery until a
  photograph is opened and resumes after it is closed. Mouse position controls
  its direction and speed: left reverses, center stops, and right advances. The
  maximum speed and enablement are configurable independently for desktop and
  mobile. Touch devices advance automatically, pausing for swipes and their inertia.

The site respects the operating system's `prefers-reduced-motion` setting,
including disabling automatic scrolling.

## Project structure

```text
public/
  admin/                 Sveltia CMS page and configuration
  uploads/               Original CMS-managed images
scripts/
  optimize-images.mjs    Build-time AVIF generator
src/
  components/Scene.jsx   WebGL gallery, scrolling, loading, and interaction
  content/               CMS-managed JSON content
  lib/imagePaths.js      Maps original upload URLs to generated AVIF URLs
  pages/                 Astro pages and document metadata
  App.jsx                React gallery entry component
  styles.css             Shared visual styles
astro.config.mjs         Astro site URL and React integration
```

Astro renders the page shell and metadata. The interactive gallery is hydrated
in the browser with React, React Three Fiber, Three.js, Lenis, and
postprocessing effects.

## Deployment

The production host should run:

```sh
npm install
npm run build
```

Publish the generated `dist` directory. Build environments must install
development dependencies because Sharp performs the AVIF conversion. The
canonical production URL is configured in `astro.config.mjs`.
