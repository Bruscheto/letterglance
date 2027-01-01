/** The paper plane without the toolbar backdrop, in the surrounding text color. */
export function LogoMark({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="16 18 96 96" aria-hidden="true">
      <use fill="currentColor" href={`${import.meta.env.BASE_URL}icon.svg#plane`} />
    </svg>
  );
}
