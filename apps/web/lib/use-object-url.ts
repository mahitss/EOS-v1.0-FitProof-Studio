import { useEffect, useState } from "react";

type ObjectUrlState = {
  source: Blob;
  url: string;
};

// useObjectUrl owns a URL.createObjectURL handle for the given blob and
// revokes it when the blob is replaced or the component unmounts. While a new
// blob is being prepared it returns null instead of a stale/revoked URL.
export function useObjectUrl(blob: Blob | null): string | null {
  const [state, setState] = useState<ObjectUrlState | null>(null);

  useEffect(() => {
    if (blob === null) {
      return;
    }
    const url = URL.createObjectURL(blob);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- object URLs are an external resource that must be created and revoked in an effect
    setState({ source: blob, url });
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [blob]);

  if (blob === null || state === null || state.source !== blob) {
    return null;
  }
  return state.url;
}
