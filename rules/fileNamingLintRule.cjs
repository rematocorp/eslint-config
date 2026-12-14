'use strict'

/**
 * Enforces the dot-suffix file naming convention for NestJS files under a context root (default `src/context/`).
 *
 * - A file containing a Nest building block or GraphQL shape must carry the
 *   matching dot suffix, with the base name derived from the class name
 *   (trailing role word folded out): class TaskResolver → Task.resolver.ts.
 * - @Resolver class names must end in "Resolver" — the merged NestJS schema
 *   is collected from providers whose class name ends in "Resolver".
 *
 * Options (all optional):
 * - root: path segment the checked files live under; paths in the lists below are relative to it
 * - excludedFiles: files that keep their names
 * - excludedDirs: directories whose files keep their names
 * - excludedBasenames: file names that are skipped in any directory
 * - queueBases: base classes that make a class a queue
 * - docs: naming guide shown in the messages, e.g. `.agents/docs/api-file-naming.md`
 */

const path = require('path')

const STRIP = {
	module: ['Module'],
	service: ['Service'],
	resolver: ['Resolver'],
	controller: ['Controller'],
	guard: ['Guard'],
	interceptor: ['Interceptor'],
	pipe: ['Pipe'],
	middleware: ['Middleware'],
	filter: ['Filter'],
	queue: ['Queue'],
	cron: ['CronJob', 'Cron'],
	dto: ['DTO', 'Dto'],
	args: ['ArgsType', 'Args'],
	input: ['InputType', 'Input'],
	type: ['Type'],
	enum: ['Enum'],
	decorator: ['Decorator'],
}

const CLASS_DECORATOR_KINDS = [
	['Module', 'module'],
	['Resolver', 'resolver'],
	['Controller', 'controller'],
]
const IMPLEMENTS_KINDS = [
	['CanActivate', 'guard'],
	['NestInterceptor', 'interceptor'],
	['PipeTransform', 'pipe'],
	['NestMiddleware', 'middleware'],
	['ExceptionFilter', 'filter'],
]
const SHAPE_DECORATOR_KINDS = [
	['ArgsType', 'args'],
	['InputType', 'input'],
	['ObjectType', 'type'],
]

const DEFAULT_ROOT = 'src/context/'
const DEFAULT_QUEUE_BASES = ['BaseQueue', 'BaseCursorQueue', 'BaseInfiniteQueue']

const stringList = { type: 'array', items: { type: 'string' } }

function fold(name, kind) {
	for (const suffix of STRIP[kind]) {
		if (name.length > suffix.length && name.endsWith(suffix)) {
			return name.slice(0, -suffix.length)
		}
	}

	return name
}

function decoratorNames(node) {
	return (node.decorators ?? [])
		.map((d) => {
			if (d.expression.type === 'CallExpression' && d.expression.callee.type === 'Identifier') {
				return d.expression.callee.name
			}

			return d.expression.type === 'Identifier' ? d.expression.name : null
		})
		.filter((name) => name !== null)
}

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
	meta: {
		type: 'problem',
		docs: {
			description: 'Enforce the dot-suffix file naming convention for NestJS files',
		},
		schema: [
			{
				type: 'object',
				properties: {
					root: { type: 'string', minLength: 1 },
					excludedFiles: stringList,
					excludedDirs: stringList,
					excludedBasenames: stringList,
					queueBases: stringList,
					docs: { type: 'string' },
				},
				additionalProperties: false,
			},
		],
		messages: {
			wrongName: 'File contains {{kind}} class "{{className}}" — rename the file to "{{expected}}"{{docs}}',
			wrongSuffix: 'File is a {{kind}} — its name must end in "{{suffix}}"{{docs}}',
			resolverName:
				'@Resolver class "{{className}}" must end in "Resolver" — the NestJS schema is collected from providers whose class name ends in "Resolver"',
		},
	},

	create(context) {
		const options = context.options[0] ?? {}
		const root = (options.root ?? DEFAULT_ROOT).replace(/\/?$/, '/')
		const excludedFiles = new Set(options.excludedFiles ?? [])
		const excludedDirs = (options.excludedDirs ?? []).map((d) => d.replace(/\/?$/, '/'))
		const excludedBasenames = new Set(options.excludedBasenames ?? [])
		const queueBases = options.queueBases ?? DEFAULT_QUEUE_BASES
		const docs = options.docs ? ` (see ${options.docs})` : ''

		const filename = context.filename.split(path.sep).join('/')
		// The root must start a path segment: `src/context/` does not match `/repo/legacysrc/context/`.
		const rootIndex = `/${filename}`.indexOf(`/${root}`)
		const rel = rootIndex === -1 ? null : filename.slice(rootIndex + root.length)
		const base = path.basename(filename)

		const isExcluded =
			rel === null ||
			excludedFiles.has(rel) ||
			excludedDirs.some((d) => rel.startsWith(d)) ||
			excludedBasenames.has(base) ||
			/Entity\.ts$/.test(base) ||
			/\.(test|spec|d)\.ts$/.test(base)

		const classes = []
		const exportedEnums = []
		let enumOnly = true
		let hasStatements = false

		return {
			ClassDeclaration(node) {
				const methodDecorators = node.body.body
					.filter((m) => m.type === 'MethodDefinition')
					.flatMap((m) => decoratorNames(m))

				classes.push({
					node,
					name: node.id ? node.id.name : null,
					decorators: decoratorNames(node),
					implementsNames: (node.implements ?? [])
						.map((i) => (i.expression.type === 'Identifier' ? i.expression.name : null))
						.filter((name) => name !== null),
					superClass: node.superClass?.type === 'Identifier' ? node.superClass.name : null,
					methodDecorators,
				})
			},

			TSEnumDeclaration(node) {
				if (node.parent.type === 'ExportNamedDeclaration') {
					exportedEnums.push(node.id.name)
				}
			},

			'Program > *'(node) {
				hasStatements = true
				const inner = node.type === 'ExportNamedDeclaration' && node.declaration ? node.declaration : node
				if (
					node.type !== 'ImportDeclaration' &&
					node.type !== 'ExpressionStatement' &&
					inner.type !== 'TSEnumDeclaration'
				) {
					enumOnly = false
				}
			},

			'Program:exit'(programNode) {
				// The Resolver class-name suffix is load-bearing regardless of file exceptions.
				for (const cls of classes) {
					if (cls.decorators.includes('Resolver') && cls.name && !cls.name.endsWith('Resolver')) {
						context.report({
							node: cls.node,
							messageId: 'resolverName',
							data: { className: cls.name },
						})
					}
				}

				if (isExcluded || rel === null) {
					return
				}

				// Classification — first match wins.
				let kind = null
				let cls
				for (const [decorator, k] of CLASS_DECORATOR_KINDS) {
					cls = classes.find((c) => c.decorators.includes(decorator))
					if (cls) {
						kind = k
						break
					}
				}
				if (!kind) {
					for (const [iface, k] of IMPLEMENTS_KINDS) {
						cls = classes.find((c) => c.implementsNames.includes(iface))
						if (cls) {
							kind = k
							break
						}
					}
				}
				if (!kind) {
					cls = classes.find((c) => c.superClass !== null && queueBases.includes(c.superClass))
					if (cls) {
						kind = 'queue'
					}
				}
				if (!kind) {
					cls = classes.find((c) => c.methodDecorators.includes('Cron'))
					if (cls) {
						kind = 'cron'
					}
				}
				if (!kind) {
					cls = classes.find((c) => c.decorators.includes('Injectable'))
					if (cls) {
						kind = 'service'
					}
				}

				let exact = true
				if (!kind && (/(?:Dto|DTO)\.ts$/.test(base) || rel.split('/').includes('dtos'))) {
					kind = 'dto'
					cls = undefined
					exact = false
				}
				if (!kind) {
					for (const [decorator, k] of SHAPE_DECORATOR_KINDS) {
						cls = classes.find((c) => c.decorators.includes(decorator))
						if (cls) {
							kind = k
							break
						}
					}
				}
				if (!kind && hasStatements && enumOnly && exportedEnums.length > 0) {
					kind = 'enum'
					cls = undefined
					exact = false
				}
				if (!kind && rel.split('/').includes('decorators') && classes.length === 0) {
					kind = 'decorator'
					cls = undefined
					exact = false
				}
				if (!kind) {
					return
				}

				const suffix = `.${kind}.ts`
				if (exact && cls && cls.name) {
					const expected = `${fold(cls.name, kind)}${suffix}`
					if (base !== expected) {
						context.report({
							node: cls.node,
							messageId: 'wrongName',
							data: { kind, className: cls.name, expected, docs },
						})
					}
				} else if (!base.endsWith(suffix)) {
					context.report({
						node: programNode,
						messageId: 'wrongSuffix',
						data: { kind, suffix, docs },
					})
				}
			},
		}
	},
}

module.exports = rule
