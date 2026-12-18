import { useState } from "react";

const defaultJacket = "/images/circle-default-jacket.webp";

type CircleJacketProps = {
  src?: string;
  alt?: string;
  loading?: "lazy" | "eager";
};

export default function CircleJacket({ src, alt = "", loading }: CircleJacketProps) {
  const [failedSource, setFailedSource] = useState<string>();
  const useDefault = !src || src === failedSource;

  return (
    <img
      src={useDefault ? defaultJacket : src}
      alt={alt}
      loading={loading}
      decoding="async"
      onError={useDefault ? undefined : () => setFailedSource(src)}
    />
  );
}
