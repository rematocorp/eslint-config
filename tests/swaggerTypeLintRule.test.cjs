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
		{
			name: 'ApiProperty from another package is ignored',
			code: "import { ApiProperty } from 'other'\nclass TestDto {\n@ApiProperty() count!: number\n}",
		},
	].map(withFile),
	invalid: [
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
		{ name: 'array factory', code: nestedDto('@Expose() @Type(() => [NestedDto]) nested!: NestedDto[]') },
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
