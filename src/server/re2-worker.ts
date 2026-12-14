import { initializeRE2 } from '@kjanat/re2-wasm/module';
import wasm from '@kjanat/re2-wasm/re2.wasm?module';

export const RE2 = await initializeRE2(wasm);
