/**
 * The 3D objects this app uses: seven from the studio set (3dicons by Vijay
 * Verma, CC0, see public/assets/3d-studio/LICENSE.txt), 400px transparent WebP
 * at /assets/3d-studio/mtrlzd/<id>.webp.
 *
 * They are the set's dark finish (charcoal with gold metal) with the gold
 * turned to the brand's royal blue, so each object keeps its own materials and
 * wears this site's colours. Mukela, 29 Dec 2026, on the gold set: "it would
 * look great on a web app with those theme colors let's do that for the
 * materialized theme". The recolouring is a hue change on the gold pixels
 * only; to add an object, run the same change on its dark-finish file.
 *
 * Ported from Mukela's component library (kit section 7). Only the objects in
 * use are copied: add a file and its id here together. The library's Fluent
 * set is left out on purpose: it reads as emoji, and this site never shows
 * emoji.
 *
 * Pick by meaning: one object per empty page, standing for what will fill it.
 */
export const ICONS_3D = ["mail", "video-camera", "megaphone", "play", "bag", "lock", "gift"] as const
export type Icon3DName = (typeof ICONS_3D)[number]
export const iconSrc = (id: Icon3DName) => `/assets/3d-studio/mtrlzd/${id}.webp`
