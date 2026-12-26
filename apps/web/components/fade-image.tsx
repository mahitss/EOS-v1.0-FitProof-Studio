"use client";

import { useEffect, useRef } from "react";

/**
 * Image that fades in gently once loaded. Uses a plain <img> because previews
 * are local blob URLs and result URLs are remote Clothsy links.
 */
export function FadeImage({
  src,
  alt,
  className,
  draggable = true,
  onError,
}: {
  src: string;
  alt: string;
  className?: string;
  draggable?: boolean;
  onError?: () => void;
}) {
  const ref = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    // Cached images can finish before React attaches the onLoad handler.
    if (ref.current?.complete && ref.current.naturalWidth > 0) {
      ref.current.setAttribute("data-loaded", "true");
    }
  }, [src]);

  return (
    // eslint-disable-next-line @next/next/no-img-element -- dynamic blob/remote URLs are not compatible with next/image optimization
    <img
      ref={ref}
      src={src}
      alt={alt}
      draggable={draggable}
      onLoad={(event) => event.currentTarget.setAttribute("data-loaded", "true")}
      onError={onError}
      className={`media-fade ${className ?? ""}`}
    />
  );
}
