'use strict'

const ts = require('typescript')

const PRIMITIVES = { Number: 'number', String: 'string', Boolean: 'boolean' }

const STRING_TYPES = { string: 'String', number: 'Number', integer: 'Number', boolean: 'Boolean', object: 'Object' }

// Descriptors: { kind: 'primitive', name: 'Number' | 'String' | 'Boolean' }, { kind: 'date' }, { kind: 'object' },
// { kind: 'class', name }, { kind: 'enum', name }, { kind: 'array', items: Descriptor[] | null }
function describe(descriptor) {
	switch (descriptor.kind) {
		case 'primitive':
			return descriptor.name
		case 'date':
			return 'Date'
		case 'object':
			return 'Object'
		case 'class':
			return descriptor.name
		case 'enum':
			return `enum ${descriptor.name ?? ''}`.trim()
		case 'array':
			return descriptor.items ? `[${descriptor.items.map(describe).join(' | ')}]` : 'array'
	}
}

function toTypeOption(descriptor) {
	if (descriptor.kind === 'enum') {
		return `enum: ${descriptor.name}`
	}
	if (descriptor.kind === 'array') {
		const [item] = descriptor.items

		return item.kind === 'enum' ? `enum: ${item.name}, isArray: true` : `type: () => [${describe(item)}]`
	}

	return `type: () => ${describe(descriptor)}`
}

function isSameDescriptor(documented, actual) {
	if (documented.kind !== actual.kind) {
		return false
	}
	if (documented.kind === 'array') {
		// `type: 'array'` does not name its items
		return (
			!documented.items || documented.items.every((item) => actual.items.some((a) => isSameDescriptor(item, a)))
		)
	}
	if (documented.kind === 'enum') {
		return !documented.name || documented.name === actual.name
	}

	return documented.name === actual.name
}

// Swagger renders `Date` as a date-time string, and an enum may restrict a plain string or number
function isCompatibleDescriptor(documented, actual) {
	if (actual.kind !== 'primitive') {
		return false
	}

	return (
		(documented.kind === 'date' && actual.name === 'String') ||
		(documented.kind === 'enum' && ['String', 'Number'].includes(actual.name))
	)
}

// `Date | string` is a date serialized as a string
function getPreferredDescriptor(descriptors) {
	if (descriptors.length === 1) {
		return descriptors[0]
	}
	const isDateString =
		descriptors.length === 2 &&
		descriptors.some((d) => d.kind === 'date') &&
		descriptors.some((d) => d.kind === 'primitive' && d.name === 'String')

	return isDateString ? descriptors.find((d) => d.kind === 'date') : null
}

function dedupe(descriptors) {
	return descriptors.filter((d, i) => descriptors.findIndex((other) => describe(other) === describe(d)) === i)
}

// Describes a TypeScript type in the terms @ApiProperty and @Type use
function createTsTypeDescriber(checker) {
	const typesBeingDescribed = new Set()

	// Returns the descriptors the property type allows, or null when it cannot be documented by a single type
	function describeTsType(type) {
		// A recursive type such as `type Json = string | Json[]` reaches itself again
		if (typesBeingDescribed.has(type)) {
			return null
		}
		typesBeingDescribed.add(type)
		try {
			return describeTsUnion(type)
		} finally {
			typesBeingDescribed.delete(type)
		}
	}

	function describeTsUnion(type) {
		if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) {
			return null
		}

		const members = type.isUnion() ? type.types : [type]
		const descriptors = []
		for (const member of members) {
			const descriptor = describeTsMember(member)
			if (!descriptor) {
				return null
			}
			descriptors.push(descriptor)
		}

		return dedupe(descriptors)
	}

	function describeTsMember(type) {
		if (type.flags & ts.TypeFlags.EnumLiteral) {
			const enumDeclaration = type.symbol?.valueDeclaration?.parent

			return {
				kind: 'enum',
				name: enumDeclaration && ts.isEnumDeclaration(enumDeclaration) ? enumDeclaration.name.text : null,
			}
		}
		if (type.flags & ts.TypeFlags.NumberLike) {
			return { kind: 'primitive', name: 'Number' }
		}
		if (type.flags & ts.TypeFlags.StringLike) {
			return { kind: 'primitive', name: 'String' }
		}
		if (type.flags & ts.TypeFlags.BooleanLike) {
			return { kind: 'primitive', name: 'Boolean' }
		}
		if (checker.isArrayType(type)) {
			const [itemType] = checker.getTypeArguments(type)
			const items = describeTsType(checker.getNonNullableType(itemType))

			// Swagger `type` cannot describe nested arrays
			return items && items.every((item) => item.kind !== 'array') ? { kind: 'array', items } : null
		}
		if (!(type.flags & ts.TypeFlags.Object) || !type.symbol) {
			return null
		}
		if (type.symbol.name === 'Date') {
			return { kind: 'date' }
		}
		if (type.symbol.flags & ts.SymbolFlags.Class) {
			return { kind: 'class', name: type.symbol.name }
		}

		return { kind: 'object' }
	}

	return describeTsType
}

module.exports = {
	meta: {
		type: 'problem',
		fixable: 'code',
		docs: {
			description: 'Require an explicit @nestjs/swagger @ApiProperty type that matches the property type',
		},
		schema: [],
	},

	create(context) {
		const services = context.sourceCode.parserServices
		if (!services?.program) {
			return {}
		}
		const checker = services.program.getTypeChecker()
		const describeTsType = createTsTypeDescriber(checker)

		// local name -> imported name, only for @nestjs/swagger imports
		const nestSwaggerImports = new Map()

		function getDecoratorName(decorator) {
			const callee = decorator.expression.type === 'CallExpression' ? decorator.expression.callee : null
			if (!callee) {
				return null
			}
			if (callee.type === 'MemberExpression') {
				return nestSwaggerImports.has(callee.object.name) ? callee.property.name : null
			}

			return nestSwaggerImports.get(callee.name) ?? null
		}

		function getPropName(member) {
			return member.key.type === 'Identifier' ? member.key.name : String(member.key.value)
		}

		// Returns the documented descriptor, `undefined` when there is none, or null when it cannot be checked
		function describeTypeOption(node) {
			if (node.type === 'ArrowFunctionExpression') {
				return node.body.type === 'BlockStatement' ? null : describeTypeOption(node.body)
			}
			if (node.type === 'ArrayExpression') {
				if (node.elements.length !== 1) {
					return null
				}
				const item = describeTypeOption(node.elements[0])

				return item ? { kind: 'array', items: [item] } : null
			}
			if (node.type === 'Literal' && typeof node.value === 'string') {
				if (node.value === 'array') {
					return { kind: 'array', items: null }
				}
				const name = STRING_TYPES[node.value]
				if (!name) {
					return null
				}

				return name === 'Object' ? { kind: 'object' } : { kind: 'primitive', name }
			}
			if (node.type === 'Identifier') {
				if (PRIMITIVES[node.name]) {
					return { kind: 'primitive', name: node.name }
				}
				if (node.name === 'Date') {
					return { kind: 'date' }
				}
				if (node.name === 'Object') {
					return { kind: 'object' }
				}

				return { kind: 'class', name: node.name }
			}

			return null
		}

		function getDocumentedType(options) {
			const option = (name) =>
				options?.properties.find((prop) => prop.key.type === 'Identifier' && prop.key.name === name)

			const isArray = option('isArray')?.value
			const wrap = (descriptor) =>
				isArray?.type === 'Literal' && isArray.value === true
					? { kind: 'array', items: [descriptor] }
					: descriptor

			const enumOption = option('enum')
			if (enumOption) {
				const name = enumOption.value.type === 'Identifier' ? enumOption.value.name : null

				return wrap({ kind: 'enum', name })
			}

			const typeOption = option('type')
			if (!typeOption) {
				return undefined
			}
			const documented = describeTypeOption(typeOption.value)

			return documented ? wrap(documented) : null
		}

		function insertTypeOption(fixer, decorator, text) {
			const [options] = decorator.expression.arguments
			if (!options) {
				const closingParen = context.sourceCode.getLastToken(decorator.expression)

				return fixer.insertTextBefore(closingParen, `{ ${text} }`)
			}
			if (options.properties.length === 0) {
				return fixer.replaceText(options, `{ ${text} }`)
			}

			return fixer.insertTextBefore(options.properties[0], `${text}, `)
		}

		return {
			ImportDeclaration(node) {
				if (node.source.value !== '@nestjs/swagger') {
					return
				}
				for (const specifier of node.specifiers) {
					nestSwaggerImports.set(
						specifier.local.name,
						specifier.type === 'ImportSpecifier' ? specifier.imported.name : null,
					)
				}
			},

			PropertyDefinition(member) {
				const decorator = (member.decorators || []).find((d) =>
					['ApiProperty', 'ApiPropertyOptional'].includes(getDecoratorName(d)),
				)
				if (!decorator) {
					return
				}

				const args = decorator.expression.arguments
				if (args.length > 1 || (args.length === 1 && args[0].type !== 'ObjectExpression')) {
					return
				}
				const [options] = args
				const hasUncheckableOption = options?.properties.some(
					(prop) =>
						prop.type !== 'Property' ||
						(prop.key.type === 'Identifier' && ['oneOf', 'anyOf', 'allOf', '$ref'].includes(prop.key.name)),
				)
				if (hasUncheckableOption) {
					return
				}

				const tsNode = services.esTreeNodeToTSNodeMap.get(member)
				const actual = describeTsType(checker.getNonNullableType(checker.getTypeAtLocation(tsNode)))
				if (!actual) {
					return
				}

				const documented = getDocumentedType(options)
				const prop = getPropName(member)
				const preferred = getPreferredDescriptor(actual)
				const expected = (preferred ? [preferred] : actual)
					.map((d) => `\`${toTypeOptionHint(d)}\``)
					.join(' or ')

				if (documented === undefined) {
					const fixable = preferred && isFixable(preferred)
					context.report({
						node: member,
						message: `Property "${prop}" has no explicit type in @ApiProperty. Add ${expected}.`,
						fix: fixable ? (fixer) => insertTypeOption(fixer, decorator, toTypeOption(preferred)) : null,
					})

					return
				}
				if (documented === null) {
					return
				}
				if (!actual.some((d) => isSameDescriptor(documented, d) || isCompatibleDescriptor(documented, d))) {
					context.report({
						node: member,
						message: `Property "${prop}" is documented as \`${describe(documented)}\` in @ApiProperty but its type is \`${actual.map(describe).join(' | ')}\`. Use ${expected}.`,
					})
				}
			},
		}

		function isFixable(descriptor) {
			if (descriptor.kind === 'enum') {
				return Boolean(descriptor.name)
			}
			if (descriptor.kind === 'array') {
				return descriptor.items.length === 1 && isFixable(descriptor.items[0])
			}

			return true
		}

		function toTypeOptionHint(descriptor) {
			if (descriptor.kind === 'array' && descriptor.items.length !== 1) {
				return `type: 'array'`
			}

			return toTypeOption(descriptor)
		}
	},
}

// Classes that a nested property holds, directly or as array items
function getNestedClassNames(descriptors) {
	return descriptors.flatMap((descriptor) => {
		if (descriptor.kind === 'class') {
			return [descriptor.name]
		}
		if (descriptor.kind === 'array') {
			return descriptor.items.filter((item) => item.kind === 'class').map((item) => item.name)
		}

		return []
	})
}

module.exports.nestedType = {
	meta: {
		type: 'problem',
		fixable: 'code',
		docs: {
			description: 'Require class-transformer @Type on nested class properties, matching the property type',
		},
		schema: [],
	},

	create(context) {
		const services = context.sourceCode.parserServices
		if (!services?.program) {
			return {}
		}
		const describeTsType = createTsTypeDescriber(services.program.getTypeChecker())

		let typeDecoratorName = null
		let classTransformerImport = null

		function getDecoratorCallee(decorator) {
			const { expression } = decorator

			return expression.type === 'CallExpression' && expression.callee.type === 'Identifier'
				? expression.callee.name
				: null
		}

		// `() => X` or `() => [X]` → 'X'
		function getTypeDecoratorClass(decorator) {
			const [factory] = decorator.expression.arguments
			if (factory?.type !== 'ArrowFunctionExpression' || factory.body.type === 'BlockStatement') {
				return undefined
			}
			const body =
				factory.body.type === 'ArrayExpression' && factory.body.elements.length === 1
					? factory.body.elements[0]
					: factory.body

			return body.type === 'Identifier' ? body.name : undefined
		}

		function addTypeImport(fixer) {
			if (typeDecoratorName) {
				return []
			}
			if (classTransformerImport) {
				const named = classTransformerImport.specifiers.filter((s) => s.type === 'ImportSpecifier')
				const last = named[named.length - 1]

				return last ? [fixer.insertTextAfter(last, ', Type')] : []
			}
			const lastImport = context.sourceCode.ast.body.filter((node) => node.type === 'ImportDeclaration').pop()

			return lastImport ? [fixer.insertTextAfter(lastImport, "\nimport { Type } from 'class-transformer'")] : []
		}

		return {
			ImportDeclaration(node) {
				if (node.source.value !== 'class-transformer') {
					return
				}
				classTransformerImport = node
				const specifier = node.specifiers.find(
					(s) => s.type === 'ImportSpecifier' && s.imported.name === 'Type',
				)
				typeDecoratorName = specifier?.local.name ?? null
			},

			PropertyDefinition(member) {
				const decorators = member.decorators || []
				if (decorators.length === 0) {
					return
				}

				const tsNode = services.esTreeNodeToTSNodeMap.get(member)
				const checker = services.program.getTypeChecker()
				const actual = describeTsType(checker.getNonNullableType(checker.getTypeAtLocation(tsNode)))
				if (!actual) {
					return
				}
				const classNames = getNestedClassNames(actual)
				const prop = member.key.type === 'Identifier' ? member.key.name : String(member.key.value)

				const typeDecorator = typeDecoratorName
					? decorators.find((d) => getDecoratorCallee(d) === typeDecoratorName)
					: undefined

				if (typeDecorator) {
					const documented = getTypeDecoratorClass(typeDecorator)
					const allowed = [...classNames, ...(actual.some((d) => d.kind === 'date') ? ['Date'] : [])]
					if (documented && allowed.length > 0 && !allowed.includes(documented)) {
						context.report({
							node: typeDecorator,
							message: `Property "${prop}" has @Type(() => ${documented}) but its type is \`${actual.map(describe).join(' | ')}\`. Use @Type(() => ${allowed.join(' | ')}).`,
						})
					}

					return
				}

				if (classNames.length !== 1) {
					return
				}
				const [className] = classNames
				context.report({
					node: member,
					message: `Property "${prop}" holds the class \`${className}\` but has no @Type. Add @Type(() => ${className}) so class-transformer creates the nested instance.`,
					fix: (fixer) => [
						...addTypeImport(fixer),
						fixer.insertTextBefore(
							decorators[0],
							`@${typeDecoratorName ?? 'Type'}(() => ${className})\n\t`,
						),
					],
				})
			},
		}
	},
}
