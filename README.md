# Remato ESLint config

## Use

```
$ yarn add --dev eslint @remato/eslint-config
```

## NestJS rules

`configs['nestjs']` adds lint rules for NestJS backends. Use it after `configs['typescript']`:

```js
import eslintConfig from '@remato/eslint-config'
import { defineConfig } from 'eslint/config'

export default defineConfig([...eslintConfig.configs['typescript'], ...eslintConfig.configs['nestjs']])
```

| Rule                        | Default files                          | Checks                                                                                                         |
| --------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `naming/file-suffix`        | `src/context/**/*.ts`, not tests       | A file with a Nest building block has the matching suffix and name (`class TaskResolver` → `Task.resolver.ts`) |
| `dto/decorator-contract`    | `src/**/*dto.ts`, `*Dto.ts`, `*DTO.ts` | class-validator decorators match the property type and nullability                                             |
| `dto/optional-null`         | same                                   | No `@IsOptional()` (lets `null` through) on a property that is not typed `\| null`                             |
| `dto/nested-type`           | same                                   | A nested class property has a matching class-transformer `@Type()` (autofix)                                   |
| `swagger/api-property-type` | same                                   | `@ApiProperty()` has an explicit `type` or `enum` that matches the property type (autofix)                     |

The `dto/nested-type` and `swagger/api-property-type` rules need type information. The DTO files use `parserOptions.project: true`, so they must be in the nearest `tsconfig.json`. A matching file outside it fails to parse. `typescript` is a peer dependency.

### Your own paths and legacy lists

`eslintConfig.nestjsConfig(options)` builds the same config with your own files. Each group takes `files` and `ignores` (ESLint globs, relative to the config file), or `false` to leave the group out. `fileSuffix.options` are the options of `naming/file-suffix`:

| Option              | Default                                                 | Meaning                                                                    |
| ------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------- |
| `root`              | `src/context/`                                          | Path segment of the checked files. The lists below are relative to it.     |
| `excludedFiles`     | `[]`                                                    | Files that keep their names. The `@Resolver` class name is still checked.  |
| `excludedDirs`      | `[]`                                                    | Directories whose files keep their names                                   |
| `excludedBasenames` | `[]`                                                    | File names that keep their names in any directory                          |
| `queueBases`        | `['BaseQueue', 'BaseCursorQueue', 'BaseInfiniteQueue']` | Base classes that make a class a queue (`.queue.ts`)                       |
| `docs`              | none                                                    | Naming guide added to the messages, e.g. `.agents/docs/api-file-naming.md` |

ai-tools (`backend/`, a legacy list of files that keep their names):

```js
...eslintConfig.nestjsConfig({
	fileSuffix: {
		ignores: ['**/*.test.ts', '**/*.spec.ts', ...FILE_SUFFIX_LEGACY],
	},
}),
```

remato (`packages/api`). It has its own `swagger/api-property-contract` rule. ESLint does not allow two plugin objects with the same name, so add the shared rules to your plugin and pass it in:

```js
const swaggerPlugin = {
	rules: {
		...eslintConfig.nestjsPlugins.swagger.rules,
		'api-property-contract': swaggerRule,
	},
}

...eslintConfig.nestjsConfig({
	fileSuffix: {
		ignores: ['**/*.test.ts'],
		options: {
			docs: '.agents/docs/api-file-naming.md',
			excludedFiles: [
				'infrastructure/graphql/requestContext/index.ts',
				'infrastructure/graphql/types/TaskType.ts',
				'infrastructure/graphql/types/TaskEntityType.ts',
				'infrastructure/graphql/types/GeojsonType.ts',
				'infrastructure/graphql/types/LocationType.ts',
				'infrastructure/queue/BaseQueue.ts',
				'infrastructure/queue/BaseCursorQueue.ts',
				'infrastructure/queue/BaseInfiniteQueue.ts',
				'infrastructure/queue/BullQueueManager.service.ts',
			],
			excludedDirs: ['infrastructure/db/typeorm/'],
			excludedBasenames: ['createTestDbTemplate.ts', 'cleanDatabase.ts'],
		},
	},
	plugins: { swagger: swaggerPlugin },
}),
```

To turn off one rule for some files, add a config after it, e.g. `{ files: ['src/legacy/**'], rules: { 'swagger/api-property-type': 'off' } }`.

## Edit and publish

1. Edit appropriate rule file
2. Run `$ yarn test`
3. Commit
4. Run `$ yarn npm publish`
5. Enter your npm credentials
6. Push to master
7. Create [Github release](https://github.com/rematocorp/eslint-config/releases)
8. Update your repository package.json dependency version using `yarn workspace xxx add @remato/eslint-config@^<version> --dev`

## Test

`$ yarn test` runs the rule tests (`tests/`, Node test runner and ESLint `RuleTester`).

To try the config in another repository, use `$ yarn pack` and add the tarball there (`yarn add --dev @remato/eslint-config@file:/path/to/package.tgz`), or use [yarn link](https://classic.yarnpkg.com/en/docs/cli/link/).
