// Data comes from the SQLite database (see src/db/). Images are not part of
// this repo: they're served by the original IAD site (or VITE_IMAGE_BASE_URL),
// which sends Access-Control-Allow-Origin: *. Image tags use
// crossOrigin="anonymous" so the service worker can cache them as normal
// (non-opaque) responses.

// Base path the site is served under, without a trailing slash ("" or "/IAD").
export const getApiBasePath = () => {
    const basePath = __BASE_PATH__
    if (basePath.endsWith('/')) {
        return basePath.slice(0, -1)
    }
    return basePath
}

// getImagePath('/images/x.jpg') → 'https://tcouch.github.io/IAD/images/x.jpg'
export const getImagePath = (imagePath) => `${__IMAGE_BASE_URL__}${imagePath}`
