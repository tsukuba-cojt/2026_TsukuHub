import type { CapacitorConfig } from '@capacitor/cli';
import { KeyboardResize, KeyboardStyle } from '@capacitor/keyboard';

const config: CapacitorConfig = {
  appId: 'com.tsukuhub.app',
  appName: 'TsukuHub',
  webDir: 'dist/ios',
  plugins: {
    Keyboard: {
      resize: KeyboardResize.Native,
      style: KeyboardStyle.Light,
      autoBackdropColor: 'auto'
    }
  }
};

export default config;
