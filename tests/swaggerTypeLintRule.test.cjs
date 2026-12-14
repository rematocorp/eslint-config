'use strict'

const { describe, it } = require('node:test')

const tsParser = require('@typescript-eslint/parser')
const { RuleTester } = require('eslint')

const swaggerTypeRule = require('../rules/swaggerTypeLintRule.cjs')

RuleTester.describe = describe
RuleTester.it = it

const ruleTester = new RuleTester({
	languageOptions: {
		parser: tsParser,
		parserOptions: {
			ecmaFeatures: { legacyDecorators: true },
			projectService: { allowDefaultProject: ['*.ts'] },
			tsconfigRootDir: __dirname,
		},
	},
})

const imports = "import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'"
const declarations = "enum Status { A = 'A' }\nclass NestedDto {}"

const dto = (body) => `${imports}\n${declarations}\nclass TestDto {\n${body}\n}`

const withFile = (testCase) => ({ filename: 'file.ts', ...testCase })

ruleTester.run('swagger/api-property-type', swaggerTypeRule, {
	valid: [
		{ name: 'number', code: dto('@ApiProperty({ type: () => Number }) count!: number') },
		{ name: 'type without arrow', code: dto('@ApiProperty({ type: Number }) count!: number') },
		{ name: 'string literal type', code: dto("@ApiProperty({ type: 'integer' }) count!: number") },
		{ name: 'nullable', code: dto('@ApiProperty({ type: () => String, nullable: true }) name!: string | null') },
		{ name: 'optional', code: dto('@ApiPropertyOptional({ type: () => Boolean }) flag?: boolean') },
		{ name: 'array', code: dto('@ApiProperty({ type: () => [Number] }) ids!: number[]') },
		{ name: 'array via isArray', code: dto('@ApiProperty({ type: Number, isArray: true }) ids!: number[]') },
		{
			name: 'recursive type is skipped',
			code: `type Json = string | Json[]\n${dto('@ApiProperty({ type: String }) value!: Json')}`,
		},
		{
			name: "type: 'array'",
			code: dto("@ApiProperty({ type: 'array', items: { type: 'number' } }) ids!: number[]"),
		},
		{ name: 'nested class', code: dto('@ApiProperty({ type: () => NestedDto }) nested!: NestedDto') },
		{ name: 'nested class array', code: dto('@ApiProperty({ type: [NestedDto] }) nested!: NestedDto[]') },
		{ name: 'enum', code: dto('@ApiProperty({ enum: Status }) status!: Status') },
		{ name: 'enum array', code: dto('@ApiProperty({ enum: Status, isArray: true }) statuses!: Status[]') },
		{ name: 'enum restricting a string', code: dto('@ApiProperty({ enum: Status }) status!: string') },
		{ name: 'enum or free-form string', code: dto('@ApiProperty({ enum: Status }) status!: Status | string') },
		{ name: 'Date', code: dto('@ApiProperty({ type: () => Date }) createdAt!: Date') },
		{ name: 'Date documenting a date string', code: dto('@ApiProperty({ type: () => Date }) dateFrom!: string') },
		{ name: 'Date or string', code: dto('@ApiProperty({ type: () => Date }) createdAt!: Date | string') },
		{ name: 'Record', code: dto("@ApiProperty({ type: 'object' }) data!: Record<string, number>") },
		{ name: 'unknown is skipped', code: dto('@ApiProperty() data!: unknown') },
		{ name: 'nested arrays are skipped', code: dto('@ApiProperty({ type: [Number] }) coordinates!: number[][]') },
		{ name: 'oneOf is skipped', code: dto('@ApiProperty({ oneOf: [] }) value!: number | string') },
		{ name: 'non-literal options are skipped', code: dto('@ApiProperty(options) count!: number') },
		{ name: 'quoted type key', code: dto("@ApiProperty({ 'type': Number }) count!: number") },
		{
			name: 'ApiProperty from another package is ignored',
			code: "import { ApiProperty } from 'other'\nclass TestDto {\n@ApiProperty() count!: number\n}",
		},
	].map(withFile),
	invalid: [
		{
			name: 'missing type with isArray is not fixed',
			code: dto('@ApiProperty({ isArray: true }) ids!: number[]'),
			output: null,
			errors: [{ message: 'Property "ids" has no explicit type in @ApiProperty. Add `type: () => [Number]`.' }],
		},
		{
			name: 'missing enum with isArray: false is not fixed',
			code: dto('@ApiProperty({ isArray: false }) statuses!: Status[]'),
			output: null,
			errors: [{ message: /has no explicit type/ }],
		},
		{
			name: 'missing type of a class that is not in scope is not fixed',
			code: `namespace ns { export class Inner {} }\n${dto('@ApiProperty() inner!: ns.Inner')}`,
			output: null,
			errors: [{ message: 'Property "inner" has no explicit type in @ApiProperty. Add `type: () => Inner`.' }],
		},
		{
			name: 'missing type of a qualified class with a same-name class in scope is not fixed',
			code: `class Inner {}\nnamespace ns { export class Inner { x = 1 } }\n${dto('@ApiProperty() inner!: ns.Inner')}`,
			output: null,
			errors: [{ message: /has no explicit type/ }],
		},
		{
			name: 'missing type, no options',
			code: dto('@ApiProperty() count!: number'),
			output: dto('@ApiProperty({ type: () => Number }) count!: number'),
			errors: [{ message: 'Property "count" has no explicit type in @ApiProperty. Add `type: () => Number`.' }],
		},
		{
			name: 'missing type, empty options',
			code: dto('@ApiProperty({}) name?: string | null'),
			output: dto('@ApiProperty({ type: () => String }) name?: string | null'),
			errors: [{ message: 'Property "name" has no explicit type in @ApiProperty. Add `type: () => String`.' }],
		},
		{
			name: 'missing type, other options',
			code: dto('@ApiPropertyOptional({ example: true }) flag?: boolean'),
			output: dto('@ApiPropertyOptional({ type: () => Boolean, example: true }) flag?: boolean'),
			errors: [{ message: 'Property "flag" has no explicit type in @ApiProperty. Add `type: () => Boolean`.' }],
		},
		{
			name: 'missing array type',
			code: dto('@ApiProperty() nested!: NestedDto[]'),
			output: dto('@ApiProperty({ type: () => [NestedDto] }) nested!: NestedDto[]'),
			errors: [
				{ message: 'Property "nested" has no explicit type in @ApiProperty. Add `type: () => [NestedDto]`.' },
			],
		},
		{
			name: 'missing enum',
			code: dto('@ApiProperty() status!: Status'),
			output: dto('@ApiProperty({ enum: Status }) status!: Status'),
			errors: [{ message: 'Property "status" has no explicit type in @ApiProperty. Add `enum: Status`.' }],
		},
		{
			name: 'missing type of a date string',
			code: dto('@ApiProperty() createdAt!: Date | string'),
			output: dto('@ApiProperty({ type: () => Date }) createdAt!: Date | string'),
			errors: [{ message: 'Property "createdAt" has no explicit type in @ApiProperty. Add `type: () => Date`.' }],
		},
		{
			name: 'missing type of a mixed union is not fixed',
			code: dto('@ApiProperty() value!: number | boolean'),
			output: null,
			errors: [
				{
					message:
						'Property "value" has no explicit type in @ApiProperty. Add `type: () => Number` or `type: () => Boolean`.',
				},
			],
		},
		{
			name: 'wrong primitive',
			code: dto('@ApiProperty({ type: () => String }) count!: number'),
			output: null,
			errors: [
				{
					message:
						'Property "count" is documented as `String` in @ApiProperty but its type is `Number`. Use `type: () => Number`.',
				},
			],
		},
		{
			name: 'array documented as a single value',
			code: dto('@ApiProperty({ type: () => Number }) ids!: number[]'),
			output: null,
			errors: [
				{
					message:
						'Property "ids" is documented as `Number` in @ApiProperty but its type is `[Number]`. Use `type: () => [Number]`.',
				},
			],
		},
		{
			name: 'wrong nested class',
			code: `${dto('@ApiProperty({ type: () => OtherDto }) nested!: NestedDto')}\nclass OtherDto {}`,
			output: null,
			errors: [
				{
					message:
						'Property "nested" is documented as `OtherDto` in @ApiProperty but its type is `NestedDto`. Use `type: () => NestedDto`.',
				},
			],
		},
		{
			name: 'enum documented as a string',
			code: dto('@ApiProperty({ type: () => String }) status!: Status'),
			output: null,
			errors: [
				{
					message:
						'Property "status" is documented as `String` in @ApiProperty but its type is `enum Status`. Use `enum: Status`.',
				},
			],
		},
	].map(withFile),
})

const transformerImport = "import { Expose, Type } from 'class-transformer'"
const nestedDto = (body, importLine = transformerImport) =>
	`${importLine}\nclass NestedDto {}\nclass OtherDto {}\nclass TestDto {\n${body}\n}`

ruleTester.run('dto/nested-type', swaggerTypeRule.nestedType, {
	valid: [
		{ name: 'nested class', code: nestedDto('@Expose() @Type(() => NestedDto) nested!: NestedDto') },
		{ name: 'nested array', code: nestedDto('@Expose() @Type(() => NestedDto) nested?: NestedDto[] | null') },
		{ name: 'Date', code: nestedDto('@Expose() @Type(() => Date) createdAt!: Date') },
		{ name: 'primitives need no @Type', code: nestedDto('@Expose() count!: number') },
		{
			name: 'recursive type is skipped',
			code: `type Json = string | Json[]\n${nestedDto('@Expose() value!: Json')}`,
		},
		{ name: 'undecorated properties are skipped', code: nestedDto('nested!: NestedDto') },
		{ name: 'union of classes is skipped', code: nestedDto('@Expose() nested!: NestedDto | OtherDto') },
	].map(withFile),
	invalid: [
		{
			name: 'missing @Type',
			code: nestedDto('@Expose() nested!: NestedDto'),
			output: nestedDto('@Type(() => NestedDto)\n\t@Expose() nested!: NestedDto'),
			errors: [
				{
					message:
						'Property "nested" holds the class `NestedDto` but has no @Type. Add @Type(() => NestedDto) so class-transformer creates the nested instance.',
				},
			],
		},
		{
			name: 'missing @Type on an array, adding the import',
			code: nestedDto('@Expose() nested!: NestedDto[]', "import { Expose } from 'class-transformer'"),
			output: nestedDto(
				'@Type(() => NestedDto)\n\t@Expose() nested!: NestedDto[]',
				"import { Expose, Type } from 'class-transformer'",
			),
			errors: [{ message: /has no @Type/ }],
		},
		{
			name: 'missing @Type without a class-transformer import',
			code: "import { IsString } from 'class-validator'\nclass NestedDto {}\nclass TestDto {\n@IsString() nested!: NestedDto\n}",
			output: "import { IsString } from 'class-validator'\nimport { Type } from 'class-transformer'\nclass NestedDto {}\nclass TestDto {\n@Type(() => NestedDto)\n\t@IsString() nested!: NestedDto\n}",
			errors: [{ message: /has no @Type/ }],
		},
		{
			name: 'array factory, which class-transformer cannot use',
			code: nestedDto('@Expose() @Type(() => [NestedDto]) nested!: NestedDto[]'),
			output: nestedDto('@Expose() @Type(() => NestedDto) nested!: NestedDto[]'),
			errors: [
				{
					message:
						'Property "nested" has @Type(() => [...]). class-transformer needs the item class, not an array: use @Type(() => NestedDto).',
				},
			],
		},
		{
			name: 'namespace import of class-transformer, adding a named import',
			code: "import * as ct from 'class-transformer'\nclass NestedDto {}\nclass TestDto {\n@ct.Expose() nested!: NestedDto\n}",
			output: "import * as ct from 'class-transformer'\nimport { Type } from 'class-transformer'\nclass NestedDto {}\nclass TestDto {\n@Type(() => NestedDto)\n\t@ct.Expose() nested!: NestedDto\n}",
			errors: [{ message: /has no @Type/ }],
		},
		{
			name: 'array factory with a spread is not fixed',
			code: nestedDto('@Expose() @Type(() => [...models]) nested!: NestedDto[]'),
			output: null,
			errors: [
				{ message: /class-transformer needs the item class, not an array: use @Type\(\(\) => ItemClass\)/ },
			],
		},
		{
			name: 'array factory with an expression item is not fixed',
			code: nestedDto('@Expose() @Type(() => [(init(), NestedDto)]) nested!: NestedDto[]'),
			output: null,
			errors: [{ message: /use @Type\(\(\) => ItemClass\)/ }],
		},
		{
			name: 'added import stays on its own line when code follows the last import',
			code: "import * as ct from 'class-transformer'; class NestedDto {}\nclass TestDto {\n@ct.Expose() nested!: NestedDto\n}",
			output: "import * as ct from 'class-transformer';\nimport { Type } from 'class-transformer'\n class NestedDto {}\nclass TestDto {\n@Type(() => NestedDto)\n\t@ct.Expose() nested!: NestedDto\n}",
			errors: [{ message: /has no @Type/ }],
		},
		{
			name: 'qualified class with a same-name class in scope is not fixed',
			code: `class Inner {}\nnamespace ns { export class Inner { x = 1 } }\n${nestedDto('@Expose() inner!: ns.Inner')}`,
			output: null,
			errors: [{ message: /has no @Type/ }],
		},
		{
			name: 'a type alias with a same-name value is not fixed',
			code: `namespace ns { export class Inner { x = 1 } }\nclass Wrong {}\ntype Inner = ns.Inner\nconst Inner = Wrong\n${nestedDto('@Expose() inner!: Inner')}`,
			output: null,
			errors: [{ message: /has no @Type/ }],
		},
		{
			name: 'a local Type declaration is not fixed',
			code: `${nestedDto('@Expose() nested!: NestedDto', "import { Expose } from 'class-transformer'")}\nconst Type = 1`,
			output: null,
			errors: [{ message: /has no @Type/ }],
		},
		{
			name: 'no import to add Type after is not fixed',
			code: 'declare function Expose(): PropertyDecorator\nclass NestedDto {}\nclass TestDto {\n@Expose() nested!: NestedDto\n}',
			output: null,
			errors: [{ message: /has no @Type/ }],
		},
		{
			name: 'another Type binding is not fixed',
			code: "import { Type } from '@nestjs/common'\nimport { IsString } from 'class-validator'\nclass NestedDto {}\nclass TestDto {\n@IsString() nested!: NestedDto\n}",
			output: null,
			errors: [{ message: /has no @Type/ }],
		},
		{
			name: 'type-only import of Type is not fixed',
			code: `import type { Type } from 'class-transformer'\n${nestedDto('@Expose() nested!: NestedDto', "import { Expose } from 'class-transformer'")}`,
			output: null,
			errors: [{ message: /has no @Type/ }],
		},
		{
			name: 'class that is not in scope is not fixed',
			code: `namespace ns { export class Inner {} }\n${nestedDto('@Expose() inner!: ns.Inner')}`,
			output: null,
			errors: [
				{
					message:
						'Property "inner" holds the class `Inner` but has no @Type. Add @Type(() => Inner) so class-transformer creates the nested instance.',
				},
			],
		},
		{
			name: '@Type with another class',
			code: nestedDto('@Expose() @Type(() => OtherDto) nested!: NestedDto'),
			output: null,
			errors: [
				{
					message:
						'Property "nested" has @Type(() => OtherDto) but its type is `NestedDto`. Use @Type(() => NestedDto).',
				},
			],
		},
	].map(withFile),
})
