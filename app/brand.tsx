/**
 * The lockup: two linked rings and the wordmark, as supplied.
 *
 * Both theme variants are rendered and CSS shows one, so the right artwork is
 * present on first paint whether the theme comes from the system or the
 * toggle. "on-dark" means the version made for dark backgrounds.
 *
 * Never rebuild this from fonts or CSS circles: the over-under crossing is a
 * masked gap in the SVG, not a stroke in the background colour.
 */
export function Brand({
  as: Tag = 'div',
  width = 140,
}: {
  as?: 'div' | 'h1'
  width?: number
}) {
  const height = Math.round((width / 139.75) * 28.93)

  return (
    <Tag className="brand">
      <span className="sr-only">daily oof</span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/lockup-on-light.svg"
        alt=""
        width={width}
        height={height}
        data-variant="light"
        style={{ width, height: 'auto' }}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/lockup-on-dark.svg"
        alt=""
        width={width}
        height={height}
        data-variant="dark"
        style={{ width, height: 'auto' }}
      />
    </Tag>
  )
}
