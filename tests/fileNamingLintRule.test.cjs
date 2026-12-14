'use strict'

const { describe, it } = require('node:test')

const tsParser = require('@typescript-eslint/parser')
const { RuleTester } = require('eslint')

const fileNamingRule = require('../rules/fileNamingLintRule.cjs')

RuleTester.describe = describe
RuleTester.it = it

const ruleTester = new RuleTester({
	languageOptions: {
		parser: tsParser,
		parserOptions: { ecmaFeatures: { legacyDecorators: true } },
	},
})

ruleTester.run('naming/file-suffix', fileNamingRule, {
	valid: [
		{
			filename: '/repo/backend/src/context/context/llm/Llm.controller.ts',
			code: '@Controller() export class LlmController {}',
		},
		{
			filename: '/repo/backend/src/context/context/llm/Llm.module.ts',
			code: '@Module({}) export class LlmModule {}',
		},
		{
			filename: '/repo/backend/src/context/context/llm/LlmConfig.service.ts',
			code: '@Injectable() export class LlmConfig {}',
		},
		{
			filename: '/repo/backend/src/context/context/mcp/Mcp.guard.ts',
			code: 'export class McpGuard implements CanActivate {}',
		},
		{
			filename: '/repo/backend/src/context/context/llm/Llm.controller.test.ts',
			code: '@Controller() export class X {}',
		},
		{ filename: '/repo/backend/src/context/infrastructure/clientIp.ts', code: 'export const TRUSTED = []' },
	],
	invalid: [
		{
			filename: '/repo/backend/src/context/context/llm/LlmController.ts',
			code: '@Controller() export class LlmController {}',
			errors: [{ messageId: 'wrongName' }],
		},
		{
			filename: '/repo/backend/src/context/context/llm/index.ts',
			code: '@Module({}) export class LlmModule {}',
			errors: [{ messageId: 'wrongName' }],
		},
		{
			filename: '/repo/backend/src/context/context/mcp/McpGuard.ts',
			code: 'export class McpGuard implements CanActivate {}',
			errors: [{ messageId: 'wrongName' }],
		},
		{
			filename: '/repo/backend/src/context/context/slack/SlackChannel.ts',
			code: "export enum SlackChannel { error = 'error' }",
			errors: [{ messageId: 'wrongSuffix' }],
		},
	],
})

ruleTester.run('naming/file-suffix with options', fileNamingRule, {
	valid: [
		{
			name: 'files outside the default root are not checked',
			filename: '/repo/backend/src/modules/llm/LlmController.ts',
			code: '@Controller() export class LlmController {}',
		},
		{
			name: 'the root must start a path segment',
			filename: '/repo/legacysrc/context/llm/LlmController.ts',
			code: '@Controller() export class LlmController {}',
		},
		{
			name: 'excluded file keeps its name',
			filename: '/repo/api/src/context/infrastructure/queue/BaseQueue.ts',
			code: '@Injectable() export class BaseQueue {}',
			options: [{ excludedFiles: ['infrastructure/queue/BaseQueue.ts'] }],
		},
		{
			name: 'file in an excluded directory keeps its name',
			filename: '/repo/api/src/context/infrastructure/db/typeorm/Connection.ts',
			code: '@Injectable() export class Connection {}',
			options: [{ excludedDirs: ['infrastructure/db/typeorm'] }],
		},
		{
			name: 'excluded basename keeps its name in any directory',
			filename: '/repo/api/src/context/a/b/cleanDatabase.ts',
			code: '@Injectable() export class CleanDatabase {}',
			options: [{ excludedBasenames: ['cleanDatabase.ts'] }],
		},
		{
			name: 'a custom root',
			filename: '/repo/backend/src/modules/llm/Llm.controller.ts',
			code: '@Controller() export class LlmController {}',
			options: [{ root: 'src/modules' }],
		},
	],
	invalid: [
		{
			name: 'a custom root is checked',
			filename: '/repo/backend/src/modules/llm/LlmController.ts',
			code: '@Controller() export class LlmController {}',
			options: [{ root: 'src/modules/' }],
			errors: [{ messageId: 'wrongName' }],
		},
		{
			name: 'docs link in the message',
			filename: '/repo/api/src/context/llm/LlmController.ts',
			code: '@Controller() export class LlmController {}',
			options: [{ docs: '.agents/docs/api-file-naming.md' }],
			errors: [
				{
					message:
						'File contains controller class "LlmController" — rename the file to "Llm.controller.ts" (see .agents/docs/api-file-naming.md)',
				},
			],
		},
		{
			name: 'no docs link by default',
			filename: '/repo/api/src/context/llm/SlackChannel.ts',
			code: "export enum SlackChannel { error = 'error' }",
			errors: [{ message: 'File is a enum — its name must end in ".enum.ts"' }],
		},
		{
			name: 'custom queue base class',
			filename: '/repo/api/src/context/llm/Import.ts',
			code: 'export class ImportQueue extends JobQueue {}',
			options: [{ queueBases: ['JobQueue'] }],
			errors: [{ message: 'File contains queue class "ImportQueue" — rename the file to "Import.queue.ts"' }],
		},
		{
			name: 'the Resolver class name is checked in an excluded file too',
			filename: '/repo/api/src/context/infrastructure/graphql/types/TaskType.ts',
			code: '@Resolver() export class TaskType {}',
			options: [{ excludedFiles: ['infrastructure/graphql/types/TaskType.ts'] }],
			errors: [{ messageId: 'resolverName' }],
		},
	],
})
