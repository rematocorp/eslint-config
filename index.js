import vueTsConfig from './configs/vue-typescript.js'
import tsConfig from './configs/typescript.js'
import reactNativeConfig from './configs/react-native.js'
import nestjsDefaultConfig, { nestjsConfig, nestjsPlugins } from './configs/nestjs.js'

const configs = {
	typescript: tsConfig,
	'vue-typescript': vueTsConfig,
	'react-native': reactNativeConfig,
	nestjs: nestjsDefaultConfig,
}

export { nestjsConfig, nestjsPlugins }

export default {
	configs,
	nestjsConfig,
	nestjsPlugins,
}
