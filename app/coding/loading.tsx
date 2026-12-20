import { GyraPreBootScreen } from "../components/GyraOrbitalLoader";

export default function CodingLoading() {
  return (
    <GyraPreBootScreen
      label="Booting Vinsin workspace…"
      sublabel="Syncing isolated files, saved threads, and sandbox runtime"
    />
  );
}
