/** A file path that wraps after a separator instead of in the middle of a folder name. */
export function PathText({ path }: { path: string }) {
  return (
    <span className="wrap-anywhere">
      {path.split(/(?<=[\\/])/).map((part, index) => (
        <span key={index}>
          {part}
          <wbr />
        </span>
      ))}
    </span>
  );
}
