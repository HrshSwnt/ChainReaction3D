import file from './build/cpp.wasm?url&inline';
import { describeRules } from './describeRules';

describeRules('C++', file);
