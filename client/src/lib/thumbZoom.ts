/**
 * Video thumbnails in the dashboard's lists grow by a fifth while their row is
 * hovered (the client, 2 Dec 2026: "enlarge the video thumbnails ... on-hover
 * by 20%"). The row carries `group/vid`; the thumbnail carries these classes.
 * Only where there is a real pointer, and without the glide for reduced motion.
 */
export const THUMB_ZOOM =
  "origin-center transition-transform duration-200 ease-out motion-reduce:transition-none [@media(hover:hover)]:group-hover/vid:scale-[1.2] [@media(hover:hover)]:group-hover/vid:shadow-md";
