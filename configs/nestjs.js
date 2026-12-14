import tsParser from '@typescript-eslint/parser'
import dtoRule from '../rules/dtoLintRule.cjs'
import fileNamingRule from '../rules/fileNamingLintRule.cjs'
import swaggerTypeRule from '../rules/swaggerTypeLintRule.cjs'

// The plugin names keep the rule ids that remato and ai-tools use (`naming/…`, `dto/…`, `swagger/…`),
// so eslint-disable comments and suppression files stay valid.
export const nestjsPlugins = {
	naming: {
		rules: {
			'file-suffix': fileNamingRule,
		},
	},
	dto: {
		rules: {
			'decorator-contract': dtoRule,
			'optional-null': dtoRule.optionalNull,
			'nested-type': swaggerTypeRule.nestedType,
		},
	},
	swagger: {
		rules: {
			'api-property-type': swaggerTypeRule,
		},
	},
}

/**
 * Builds the NestJS lint config. Each group takes its own `files` and `ignores`, or `false` to leave it out.
 *
 * @param {object} [options]
 * @param {false | { files?: string[], ignores?: string[], options?: object }} [options.fileSuffix]
 *   `naming/file-suffix`; `options` are the rule options (root, excluded lists, docs).
 * @param {false | { files?: string[], ignores?: string[] }} [options.dto]
 *   `dto/*` and `swagger/api-property-type`, with type information from the nearest tsconfig.json.
 * @param {{ naming?: object, dto?: object, swagger?: object }} [options.plugins]
 *   Plugin objects to use instead of the built-in ones. Needed when the repo binds one of these plugin names
 *   to its own plugin too (ESLint does not allow two objects under one name): spread `nestjsPlugins.<name>.rules`
 *   into that plugin and pass it here.
 */
export function nestjsConfig({ fileSuffix = {}, dto = {}, plugins = {} } = {}) {
	const plugin = (name) => ({ [name]: plugins[name] ?? nestjsPlugins[name] })
	const config = []

	if (fileSuffix) {
		config.push({
			name: '@remato/nestjs/file-suffix',
			files: fileSuffix.files ?? ['src/context/**/*.ts'],
			ignores: fileSuffix.ignores ?? ['**/*.test.ts', '**/*.spec.ts'],
			plugins: plugin('naming'),
			rules: {
				'naming/file-suffix': fileSuffix.options ? ['error', fileSuffix.options] : 'error',
			},
		})
	}

	if (dto) {
		config.push({
			name: '@remato/nestjs/dto',
			files: dto.files ?? ['src/**/*dto.ts', 'src/**/*Dto.ts', 'src/**/*DTO.ts'],
			...(dto.ignores ? { ignores: dto.ignores } : {}),
			languageOptions: {
				parser: tsParser,
				parserOptions: {
					project: true,
					sourceType: 'module',
					ecmaFeatures: {
						legacyDecorators: true,
					},
				},
			},
			plugins: { ...plugin('dto'), ...plugin('swagger') },
			rules: {
				'dto/decorator-contract': 'error',
				'dto/optional-null': 'error',
				'dto/nested-type': 'error',
				'swagger/api-property-type': 'error',
			},
		})
	}

	return config
}

export default nestjsConfig()
