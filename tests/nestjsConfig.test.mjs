import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ESLint } from 'eslint'

import eslintConfig from '../index.js'

const { configs, nestjsConfig, nestjsPlugins } = eslintConfig

async function lint(config, filePath, code) {
	const eslint = new ESLint({ cwd: '/repo/backend', overrideConfigFile: true, overrideConfig: config })
	const [result] = await eslint.lintText(code, { filePath })

	return result.messages.map((m) => m.ruleId ?? m.message)
}

describe('nestjs config', () => {
	it('default config checks file names under src/context', async () => {
		const config = [...configs['typescript'], ...configs['nestjs']]
		const code = '@Controller() export class LlmController {}\n'

		assert.deepEqual(await lint(config, '/repo/backend/src/context/llm/LlmController.ts', code), [
			'naming/file-suffix',
		])
		assert.deepEqual(await lint(config, '/repo/backend/src/context/llm/Llm.controller.ts', code), [])
		assert.deepEqual(await lint(config, '/repo/backend/src/context/llm/LlmController.test.ts', code), [])
	})

	it('takes files, ignores and rule options per repo', async () => {
		const config = [
			...configs['typescript'],
			...nestjsConfig({
				fileSuffix: {
					files: ['src/modules/**/*.ts'],
					ignores: ['src/modules/legacy/**'],
					options: { root: 'src/modules/' },
				},
				dto: false,
			}),
		]
		const code = '@Controller() export class LlmController {}\n'

		assert.deepEqual(await lint(config, '/repo/backend/src/modules/llm/LlmController.ts', code), [
			'naming/file-suffix',
		])
		assert.deepEqual(await lint(config, '/repo/backend/src/modules/legacy/LlmController.ts', code), [])
		assert.deepEqual(await lint(config, '/repo/backend/src/context/llm/LlmController.ts', code), [])
	})

	it('leaves out a group set to false', () => {
		assert.deepEqual(
			nestjsConfig({ fileSuffix: false }).map((c) => c.name),
			['@remato/nestjs/dto'],
		)
		assert.deepEqual(
			nestjsConfig({ dto: false }).map((c) => c.name),
			['@remato/nestjs/file-suffix'],
		)
	})

	it('uses a plugin object the repo passes, so the repo can bind the same plugin name', async () => {
		const ownRule = { create: () => ({}) }
		const swagger = { rules: { ...nestjsPlugins.swagger.rules, 'api-property-contract': ownRule } }
		const own = { files: ['**/*.ts'], plugins: { swagger }, rules: { 'swagger/api-property-contract': 'error' } }

		await assert.rejects(
			lint([...configs['typescript'], ...configs['nestjs'], own], '/repo/backend/src/a/Item.dto.ts', ''),
			/Cannot redefine plugin "swagger"/,
		)
		const eslint = new ESLint({
			cwd: '/repo/backend',
			overrideConfigFile: true,
			overrideConfig: [...configs['typescript'], ...nestjsConfig({ plugins: { swagger } }), own],
		})
		const config = await eslint.calculateConfigForFile('/repo/backend/src/a/Item.dto.ts')

		assert.equal(config.plugins.swagger, swagger)
		assert.equal(config.rules['swagger/api-property-type'][0], 2)
		assert.equal(config.rules['swagger/api-property-contract'][0], 2)
	})
})
