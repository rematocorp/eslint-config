'use strict'

const { describe, it } = require('node:test')

const tsParser = require('@typescript-eslint/parser')
const { RuleTester } = require('eslint')

const dtoRule = require('../rules/dtoLintRule.cjs')

RuleTester.describe = describe
RuleTester.it = it

const ruleTester = new RuleTester({
	languageOptions: {
		parser: tsParser,
		parserOptions: { ecmaFeatures: { legacyDecorators: true } },
	},
})

const imports = `
import { Type } from 'class-transformer'
import { Equals, IsArray, IsBoolean, IsEnum, IsNumber, IsOptional, IsString, ValidateIf, ValidateNested } from 'class-validator'
`

function dto(body) {
	return `${imports}\nclass TestDto {\n${body}\n}`
}

const missing = (prop, decorators) => `Property "${prop}" is missing decorators: ${decorators}`
const stringDecorators = 'IsString | IsUUID | IsDateString | IsEmail | IsIn | IsDateType | IsDecimal | IsNumberString'
const numberDecorators = 'IsNumber | IsInt | IsLatitude | IsLongitude | IsNumeric | IsNumberOrNull'

ruleTester.run('dto/decorator-contract', dtoRule, {
	valid: [
		{ name: 'required string', code: dto('@IsString() name: string') },
		{ name: 'required number', code: dto('@IsNumber() count: number') },
		{ name: 'required boolean', code: dto('@IsBoolean() active: boolean') },
		{ name: 'optional with @IsOptional()', code: dto('@IsOptional() @IsString() name?: string') },
		{ name: 'optional with @IsOptionalProp()', code: dto('@IsOptionalProp() @IsString() name?: string') },
		{ name: 'nullable with @IsNullable()', code: dto('@IsNullable() @IsString() name: string | null') },
		{ name: 'nullish with @IsOptional()', code: dto('@IsOptional() @IsString() name?: string | null') },
		{ name: 'optional with @Equals(undefined)', code: dto('@Equals(undefined) @IsString() name?: string') },
		{
			name: 'ValidateIf depending on another field is trusted',
			code: dto('@ValidateIf((o) => o.kind === "x") @IsString() name?: string | null'),
		},
		{
			name: 'ValidateIf skipping null on a nullable property',
			code: dto('@ValidateIf((_, value) => value !== null) @IsString() name: string | null'),
		},
		{
			name: 'ValidateIf skipping nullish on a nullish property',
			code: dto('@ValidateIf((_, value) => value != null) @IsString() name?: string | null'),
		},
		{ name: 'string array with each', code: dto('@IsArray() @IsString({ each: true }) tags: string[]') },
		{
			name: 'nested dto',
			code: dto('@ValidateNested() @Type(() => ItemDto) item: ItemDto'),
		},
		{
			name: 'nested dto array',
			code: dto('@IsArray() @ValidateNested({ each: true }) @Type(() => ItemDto) items: ItemDto[]'),
		},
		{ name: 'enum', code: dto('@IsEnum(Kind) kind: Kind') },
		{ name: 'Date', code: dto('@IsDate() at: Date') },
		{ name: 'Record', code: dto('@IsObject() meta: Record<string, string>') },
		{ name: '@Transform() opts out of type checks', code: dto('@Transform(fn) @IsOptional() name?: string') },
		{ name: 'unvalidated unknown is ignored', code: dto('@IsString() name: string\nmeta: unknown') },
		{ name: 'class without validators is not a dto', code: 'class Plain { name?: string | null }' },
		{
			name: 'IsOptionalProp alone is not a class-validator import but still marks a dto',
			code: 'class TestDto { @IsOptionalProp() @IsString() name?: string }',
		},
	],
	invalid: [
		{
			name: 'missing type decorator',
			code: dto('@IsNumber() name: string'),
			errors: [{ message: missing('name', stringDecorators) }],
		},
		{
			name: 'missing number decorator',
			code: dto('@IsString() id: string\ncount: number'),
			errors: [{ message: missing('count', numberDecorators) }],
		},
		{
			name: 'optional without an undefined-skipping decorator',
			code: dto('@IsString() name?: string'),
			errors: [{ message: missing('name', 'IsOptionalProp | IsOptional') }],
		},
		{
			name: 'undefined in union without an undefined-skipping decorator',
			code: dto('@IsString() name: string | undefined'),
			errors: [{ message: missing('name', 'IsOptionalProp | IsOptional') }],
		},
		{
			name: 'nullable without a null-skipping decorator',
			code: dto('@IsString() name: string | null'),
			errors: [{ message: missing('name', 'IsOptional | IsNullable') }],
		},
		{
			name: '@IsOptionalProp() does not skip null',
			code: dto('@IsOptionalProp() @IsString() name?: string | null'),
			errors: [{ message: missing('name', 'IsOptional | IsNullable') }],
		},
		{
			name: 'ValidateIf skipping only null does not skip undefined',
			code: dto('@ValidateIf((_, value) => value !== null) @IsString() name?: string | null'),
			errors: [{ message: missing('name', 'IsOptionalProp | IsOptional') }],
		},
		{
			name: 'required property with @IsOptionalProp()',
			code: dto('@IsOptionalProp() @IsString() name: string'),
			errors: [
				{
					message:
						'Property "name" is declared required but @IsOptionalProp() lets undefined through. Declare it optional (`name?:`), or use @IsNullable() if only null is allowed.',
				},
			],
		},
		{
			name: 'required property with a ValidateIf skipping undefined (block body)',
			code: dto('@ValidateIf(function (_, value) { return undefined !== value }) @IsString() name: string'),
			errors: [{ message: /^Property "name" is declared required but @ValidateIf\(…\) lets undefined through/ }],
		},
		{
			name: 'array without @IsArray()',
			code: dto('@IsString({ each: true }) tags: string[]'),
			errors: [{ message: missing('tags', 'IsArray') }],
		},
		{
			name: 'array element validator without { each: true }',
			code: dto('@IsArray() @IsString() tags: string[]'),
			errors: [
				{
					message:
						'@IsString() on array property "tags" validates the array itself, not its elements. Add { each: true }.',
				},
			],
		},
		{
			name: 'dto array without @ValidateNested()',
			code: dto('@IsArray() @Type(() => ItemDto) items: ItemDto[]'),
			errors: [{ message: missing('items', 'ValidateNested') }],
		},
		{
			name: '@ValidateNested() without @Type()',
			code: dto('@ValidateNested() item: ItemDto'),
			errors: [{ message: missing('item', 'Type(() => ItemDto)') }],
		},
		{
			name: 'unvalidated object reference',
			code: dto('@IsString() id: string\nitem: ItemDto'),
			errors: [{ message: missing('item', 'Type(() => ItemDto), ValidateNested | IsEnum | IsIn') }],
		},
		{
			name: 'Date without a date decorator',
			code: dto('@IsString() id: string\nat: Date'),
			errors: [{ message: missing('at', 'IsDate | IsDateString | IsDateType') }],
		},
		{
			name: 'decorators imported from class-validator mark the class as a dto',
			code: dto('@IsBoolean() active: boolean\nname?: string'),
			errors: [{ message: missing('name', `IsOptionalProp | IsOptional, ${stringDecorators}`) }],
		},
	],
})

ruleTester.run('dto/optional-null', dtoRule.optionalNull, {
	valid: [
		{ name: '@IsOptionalProp() rejects null', code: dto('@IsOptionalProp() @IsString() name?: string') },
		{ name: '@IsOptional() on a nullable property', code: dto('@IsOptional() @IsString() name?: string | null') },
		{ name: '@IsNullable() on a nullable property', code: dto('@IsNullable() @IsString() name: string | null') },
		{
			name: 'ValidateIf skipping only undefined',
			code: dto('@ValidateIf((_, value) => value !== undefined) @IsString() name?: string'),
		},
		{
			name: 'ValidateIf depending on another field is trusted',
			code: dto('@ValidateIf((o) => o.enabled) @IsString() name?: string'),
		},
		{ name: 'missing decorators are left to decorator-contract', code: dto('@IsString() name?: number') },
	],
	invalid: [
		{
			name: '@IsOptional() on a property not typed as nullable',
			code: dto('@IsOptional() @IsString() name?: string'),
			errors: [
				{
					message:
						'Property "name" accepts null through @IsOptional(). Declare it as `type | null`, or use @IsOptionalProp() to reject null.',
				},
			],
		},
		{
			name: '@IsNullable() on a property not typed as nullable',
			code: dto('@IsNullable() @IsString() name: string'),
			errors: [{ message: /^Property "name" accepts null through @IsNullable\(\)/ }],
		},
		{
			name: 'ValidateIf skipping nullish on a property not typed as nullable',
			code: dto('@ValidateIf((_, value) => value !== null && value !== undefined) @IsString() name?: string'),
			errors: [{ message: /^Property "name" accepts null through @ValidateIf\(…\)/ }],
		},
	],
})
