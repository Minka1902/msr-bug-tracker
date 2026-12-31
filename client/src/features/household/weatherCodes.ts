import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudRainWind,
  CloudSnow,
  CloudSun,
  Moon,
  Snowflake,
  Sun,
  type LucideIcon,
} from 'lucide-react';

interface Sky {
  label: string;
  icon: LucideIcon;
  nightIcon?: LucideIcon;
}

/** WMO weather codes, by the highest code each kind of sky covers. */
const SKIES: [number, Sky][] = [
  [0, { label: 'Clear', icon: Sun, nightIcon: Moon }],
  [1, { label: 'Mostly clear', icon: CloudSun, nightIcon: CloudMoon }],
  [2, { label: 'Partly cloudy', icon: CloudSun, nightIcon: CloudMoon }],
  [3, { label: 'Cloudy', icon: Cloud }],
  [48, { label: 'Fog', icon: CloudFog }],
  [57, { label: 'Drizzle', icon: CloudDrizzle }],
  [67, { label: 'Rain', icon: CloudRain }],
  [77, { label: 'Snow', icon: Snowflake }],
  [82, { label: 'Showers', icon: CloudRainWind }],
  [86, { label: 'Snow showers', icon: CloudSnow }],
  [Infinity, { label: 'Thunderstorm', icon: CloudLightning }],
];

export const skyOf = (code: number, isDay = true) => {
  const { label, icon, nightIcon } = SKIES.find(([highest]) => code <= highest)![1];
  return { label, Icon: isDay ? icon : (nightIcon ?? icon) };
};
