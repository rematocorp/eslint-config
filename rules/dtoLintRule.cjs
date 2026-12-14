'use strict'

// IsDecimal and IsNumberString validate numeric strings, not numbers
const stringTypeDecorators = [
	'IsString',
	'IsUUID',
	'IsDateString',
	'IsEmail',
	'IsIn',
	'IsDateType',
	'IsDecimal',
	'IsNumberString',
]
const numberTypeDecorators = ['IsNumber', 'IsInt', 'IsLatitude', 'IsLongitude', 'IsNumeric', 'IsNumberOrNull']
const booleanTypeDecorators = ['IsBoolean', 'IsBooleanLike']
const dateTypeDecorators = ['IsDate', 'IsDateString', 'IsDateType']
const geoDecorators = ['IsLatLongArray', 'IsGeojson']
const allDataTypeDecorators = [
	...stringTypeDecorators,
	...numberTypeDecorators,
	...booleanTypeDecorators,
	...dateTypeDecorators,
	...geoDecorators,
	'IsEnum',
	'IsObject',
]
// `ValidateIf` depending on other fields cannot be resolved statically and is trusted to skip both.
// A predicate on the value itself is resolved to what it skips: ValidateIf(undefined) / (null) / (nullish).
const undefinedSkippingDecorators = [
	'IsOptional',
	'IsOptionalProp',
	'CanBeEmpty',
	'ValidateIf',
	'ValidateIf(undefined)',
	'ValidateIf(nullish)',
]
const nullSkippingDecorators = [
	'IsOptional',
	'CanBeEmpty',
	'IsNullable',
	'IsNumberOrNull',
	'ValidateIf',
	'ValidateIf(null)',
	'ValidateIf(nullish)',
]
const nullLeakingDecorators = ['IsOptional', 'CanBeEmpty', 'IsNullable', 'ValidateIf(null)', 'ValidateIf(nullish)']
const undefinedLeakingDecorators = [
	'IsOptional',
	'IsOptionalProp',
	'CanBeEmpty',
	'ValidateIf(undefined)',
	'ValidateIf(nullish)',
]
const customValidatorDecorators = [
	'IsOptionalProp',
	'IsNullable',
	'CanBeEmpty',
	'IsBooleanLike',
	'IsDateType',
	'IsNumeric',
	'IsNumberOrNull',
	...geoDecorators,
]

function createRule({ description, reportsNullLeak }) {
	return {
		meta: {
			type: 'problem',
			docs: {
				description,
			},
			schema: [],
		},

		create(context) {
			const validatorDecorators = new Set(customValidatorDecorators)

			function getDecoratorName(decorator) {
				if (decorator.expression.type !== 'CallExpression') {
					return null
				}
				const { callee } = decorator.expression

				return callee.type === 'MemberExpression' ? callee.property.name : callee.name
			}

			function getDecoratorNames(member) {
				return (member.decorators || []).map(getDecoratorName).filter(Boolean)
			}

			function hasEachOption(decorator) {
				return decorator.expression.arguments.some(
					(arg) =>
						arg.type === 'ObjectExpression' &&
						arg.properties.some(
							(prop) =>
								prop.type === 'Property' &&
								prop.key.type === 'Identifier' &&
								prop.key.name === 'each' &&
								prop.value.type === 'Literal' &&
								prop.value.value === true,
						),
				)
			}

			function checkEachOption(member) {
				for (const decorator of member.decorators) {
					const name = getDecoratorName(decorator)
					if (!reportsNullLeak && allDataTypeDecorators.includes(name) && !hasEachOption(decorator)) {
						context.report({
							node: decorator,
							message: `@${name}() on array property "${getPropName(member)}" validates the array itself, not its elements. Add { each: true }.`,
						})
					}
				}
			}

			function getPropName(member) {
				return member.key.type === 'Identifier' ? member.key.name : String(member.key.value)
			}

			function getUnionInfo(typeNode) {
				if (typeNode.type !== 'TSUnionType') {
					return {
						baseType: typeNode,
						hasNull: false,
						hasUndefined: false,
						isComplex: false,
					}
				}

				let hasNull = false
				let hasUndefined = false
				const nonNullable = []

				for (const t of typeNode.types) {
					if (t.type === 'TSNullKeyword') {
						hasNull = true
					} else if (t.type === 'TSUndefinedKeyword') {
						hasUndefined = true
					} else {
						nonNullable.push(t)
					}
				}

				return {
					hasNull,
					hasUndefined,
					baseType: nonNullable.length === 1 ? nonNullable[0] : null,
					isComplex: nonNullable.length > 1,
				}
			}

			function getNestedTypeName(typeNode) {
				const node = typeNode && typeNode.type === 'TSArrayType' ? typeNode.elementType : typeNode

				return node && node.type === 'TSTypeReference' && node.typeName.type === 'Identifier'
					? node.typeName.name
					: '…'
			}

			function getMissingDecorator(decorators, decoratorsToCheck) {
				return decoratorsToCheck.some((decorator) => decorators.includes(decorator))
					? null
					: decoratorsToCheck.join(' | ')
			}

			function hasEqualsUndefined(member) {
				return member.decorators.some(
					(decorator) =>
						getDecoratorName(decorator) === 'Equals' &&
						decorator.expression.arguments[0]?.type === 'Identifier' &&
						decorator.expression.arguments[0].name === 'undefined',
				)
			}

			function isValueParam(node, paramName) {
				return node.type === 'Identifier' && node.name === paramName
			}

			function getComparedNullish(node, paramName) {
				if (node.type !== 'BinaryExpression' || !['!==', '!='].includes(node.operator)) {
					return null
				}
				const other = isValueParam(node.left, paramName)
					? node.right
					: isValueParam(node.right, paramName)
						? node.left
						: null
				if (!other) {
					return null
				}
				const isNull = other.type === 'Literal' && other.value === null
				const isUndefined = other.type === 'Identifier' && other.name === 'undefined'
				if (node.operator === '!=' && (isNull || isUndefined)) {
					return 'nullish'
				}

				return isNull ? 'null' : isUndefined ? 'undefined' : null
			}

			// Resolves `ValidateIf((_, value) => value !== null)` and similar to what it skips
			function getValidateIfSkips(decorator) {
				const predicate = decorator.expression.arguments[0]
				const valueParam = predicate?.params?.[1]
				if (
					!predicate ||
					!['ArrowFunctionExpression', 'FunctionExpression'].includes(predicate.type) ||
					valueParam?.type !== 'Identifier'
				) {
					return null
				}
				const body =
					predicate.body.type === 'BlockStatement'
						? predicate.body.body.length === 1 && predicate.body.body[0].type === 'ReturnStatement'
							? predicate.body.body[0].argument
							: null
						: predicate.body
				if (!body) {
					return null
				}
				if (body.type === 'LogicalExpression' && body.operator === '&&') {
					const skips = [
						getComparedNullish(body.left, valueParam.name),
						getComparedNullish(body.right, valueParam.name),
					]

					return skips.includes('null') && skips.includes('undefined') ? 'nullish' : null
				}

				return getComparedNullish(body, valueParam.name)
			}

			function getNullContractDecorators(member) {
				return (member.decorators || [])
					.map((decorator) => {
						const name = getDecoratorName(decorator)
						if (name !== 'ValidateIf') {
							return name
						}
						const skips = getValidateIfSkips(decorator)

						return skips ? `ValidateIf(${skips})` : name
					})
					.filter(Boolean)
			}

			function formatDecorator(name) {
				return name.startsWith('ValidateIf(') ? '@ValidateIf(…)' : `@${name}()`
			}

			function getMissingNullContractDecorators({ member, decorators, hasNull, hasUndefined }) {
				const skipsUndefined =
					undefinedSkippingDecorators.some((d) => decorators.includes(d)) || hasEqualsUndefined(member)
				const skipsNull = nullSkippingDecorators.some((d) => decorators.includes(d))

				return [
					hasUndefined && !skipsUndefined ? 'IsOptionalProp | IsOptional' : null,
					hasNull && !skipsNull ? 'IsOptional | IsNullable' : null,
				]
			}

			function checkNullLeaks({ member, decorators, hasNull, hasUndefined }) {
				const undefinedLeakingDecorator = undefinedLeakingDecorators.find((d) => decorators.includes(d))
				if (!reportsNullLeak && undefinedLeakingDecorator && !hasUndefined) {
					context.report({
						node: member,
						message: `Property "${getPropName(member)}" is declared required but ${formatDecorator(undefinedLeakingDecorator)} lets undefined through. Declare it optional (\`${getPropName(member)}?:\`), or use @IsNullable() if only null is allowed.`,
					})
				}

				const nullLeakingDecorator = nullLeakingDecorators.find((d) => decorators.includes(d))
				if (reportsNullLeak && nullLeakingDecorator && !hasNull) {
					context.report({
						node: member,
						message: `Property "${getPropName(member)}" accepts null through ${formatDecorator(nullLeakingDecorator)}. Declare it as \`type | null\`, or use @IsOptionalProp() to reject null.`,
					})
				}
			}

			function getMissingArrayDecorators(member, decorators, elementType) {
				checkEachOption(member)

				const missing = [getMissingDecorator(decorators, ['IsArray'])]

				const elBaseType = elementType.type === 'TSUnionType' ? getUnionInfo(elementType).baseType : elementType
				if (elBaseType?.type === 'TSStringKeyword') {
					missing.push(getMissingDecorator(decorators, stringTypeDecorators))
				}
				if (elBaseType?.type === 'TSNumberKeyword') {
					missing.push(getMissingDecorator(decorators, numberTypeDecorators))
				}
				if (elementType.type === 'TSTypeReference' && /dto$/i.test(elementType.typeName.name)) {
					missing.push(getMissingDecorator(decorators, ['ValidateNested']))
				}

				return missing
			}

			function getMissingTypeReferenceDecorators(decorators, typeName) {
				if (typeName === 'Record') {
					return [getMissingDecorator(decorators, ['IsObject'])]
				}
				if (typeName === 'Date') {
					return [getMissingDecorator(decorators, dateTypeDecorators)]
				}
				if (allDataTypeDecorators.some((d) => decorators.includes(d))) {
					return []
				}

				return [
					decorators.includes('Type') ? null : `Type(() => ${typeName})`,
					getMissingDecorator(decorators, ['ValidateNested', 'IsEnum', 'IsIn']),
				]
			}

			function getMissingTypeDecorators(member, decorators, baseType) {
				switch (baseType.type) {
					case 'TSStringKeyword': {
						return [getMissingDecorator(decorators, stringTypeDecorators)]
					}
					case 'TSNumberKeyword': {
						return [getMissingDecorator(decorators, numberTypeDecorators)]
					}
					case 'TSBooleanKeyword': {
						return [getMissingDecorator(decorators, booleanTypeDecorators)]
					}
					case 'TSArrayType': {
						return getMissingArrayDecorators(member, decorators, baseType.elementType)
					}
					case 'TSTypeReference': {
						return getMissingTypeReferenceDecorators(decorators, baseType.typeName.name)
					}
					default: {
						return []
					}
				}
			}

			return {
				ImportDeclaration(node) {
					if (node.source.value !== 'class-validator') {
						return
					}
					for (const specifier of node.specifiers) {
						if (specifier.type === 'ImportSpecifier') {
							validatorDecorators.add(specifier.imported.name)
						}
					}
				},

				'ClassDeclaration:exit'(node) {
					const isDto = node.body.body.some(
						(member) =>
							member.type === 'PropertyDefinition' &&
							getDecoratorNames(member).some((d) => validatorDecorators.has(d)),
					)
					if (!isDto) {
						return
					}

					for (const member of node.body.body) {
						if (member.type !== 'PropertyDefinition' || !member.typeAnnotation) {
							continue
						}

						const decorators = getDecoratorNames(member)
						const hasTypeDecorator = decorators.includes('Type')

						const typeNode = member.typeAnnotation.typeAnnotation
						const unionInfo = getUnionInfo(typeNode)
						const { baseType, hasNull, isComplex } = unionInfo
						const hasUndefined = unionInfo.hasUndefined || Boolean(member.optional)

						const isUnvalidatedAny =
							['TSUnknownKeyword', 'TSAnyKeyword'].includes(typeNode.type) &&
							!decorators.some((d) => validatorDecorators.has(d))
						const nullContract = {
							member,
							decorators: getNullContractDecorators(member),
							hasNull,
							hasUndefined,
						}
						if (!isUnvalidatedAny) {
							checkNullLeaks(nullContract)
						}

						const checksType =
							baseType &&
							!isComplex &&
							!decorators.includes('Transform') &&
							!geoDecorators.some((d) => decorators.includes(d))

						const missingDecorators = [
							...(isUnvalidatedAny ? [] : getMissingNullContractDecorators(nullContract)),
							...(checksType ? getMissingTypeDecorators(member, decorators, baseType) : []),
							decorators.includes('ValidateNested') && !hasTypeDecorator
								? `Type(() => ${getNestedTypeName(baseType)})`
								: null,
						].filter(Boolean)

						if (!reportsNullLeak && missingDecorators.length) {
							context.report({
								node: member,
								message: `Property "${getPropName(member)}" is missing decorators: ${[...new Set(missingDecorators)].join(', ')}`,
							})
						}
					}
				},
			}
		},
	}
}

module.exports = createRule({
	description: 'Enforce class-validator decorator contract based on property type',
	reportsNullLeak: false,
})

module.exports.optionalNull = createRule({
	description: 'Disallow optional decorators that let null through to properties not typed as nullable',
	reportsNullLeak: true,
})
