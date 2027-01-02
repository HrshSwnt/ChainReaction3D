import file from './build/rust.wasm?url&inline';
import { describeRules } from './describeRules';

describeRules('Rust', file);
