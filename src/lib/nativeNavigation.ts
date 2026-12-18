export const nativeTabNavigationKey = "tsukuhub:native-tab-navigation";

export function nativeScrollPositionKey(pathname: string) {
  return `tsukuhub:native-scroll:${pathname}`;
}
