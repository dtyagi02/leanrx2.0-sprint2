import { GraphQLError, Kind } from 'graphql';

export const MAX_GRAPHQL_DEPTH = 7;
export const MAX_GRAPHQL_COMPLEXITY = 1000;
export const MAX_GRAPHQL_ALIASES = 40;

const LIST_FIELD_WEIGHTS = new Map([
  ['subjects', 2],
  ['enrollments', 2],
  ['topics', 2],
  ['questions', 2],
  ['resources', 2],
  ['progress', 2],
  ['attempts', 2],
  ['strongTopics', 2],
  ['developingTopics', 2],
  ['weakTopics', 2],
  ['notStartedTopics', 2],
  ['reviewDueTopics', 2],
  ['recommendations', 2],
  ['topicScores', 2],
  ['questionResults', 2],
  ['history', 2],
]);

function collectFragments(document) {
  const fragments = new Map();
  for (const definition of document.definitions) {
    if (definition.kind === Kind.FRAGMENT_DEFINITION) {
      fragments.set(definition.name.value, definition);
    }
  }
  return fragments;
}

function measureSelectionSet(selectionSet, fragments, currentDepth, visitedFragments) {
  if (!selectionSet) {
    return { maxDepth: currentDepth, complexity: 0, aliases: 0 };
  }

  let maxDepth = currentDepth;
  let complexity = 0;
  let aliases = 0;

  for (const selection of selectionSet.selections) {
    if (selection.kind === Kind.FIELD) {
      if (selection.name.value.startsWith('__')) {
        // Allow standard introspection fields without inflating query cost unnecessarily,
        // still enforcing depth bounds.
        if (selection.selectionSet) {
          const child = measureSelectionSet(
            selection.selectionSet,
            fragments,
            currentDepth + 1,
            visitedFragments
          );
          maxDepth = Math.max(maxDepth, child.maxDepth);
          complexity += 1 + child.complexity;
          aliases += child.aliases;
        } else {
          complexity += 1;
        }
        continue;
      }

      if (selection.alias) {
        aliases += 1;
      }

      const fieldWeight = LIST_FIELD_WEIGHTS.get(selection.name.value) ?? 1;
      if (selection.selectionSet) {
        const child = measureSelectionSet(
          selection.selectionSet,
          fragments,
          currentDepth + 1,
          visitedFragments
        );
        maxDepth = Math.max(maxDepth, child.maxDepth);
        complexity += fieldWeight + child.complexity;
        aliases += child.aliases;
      } else {
        maxDepth = Math.max(maxDepth, currentDepth + 1);
        complexity += fieldWeight;
      }
    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
      const child = measureSelectionSet(
        selection.selectionSet,
        fragments,
        currentDepth,
        visitedFragments
      );
      maxDepth = Math.max(maxDepth, child.maxDepth);
      complexity += child.complexity;
      aliases += child.aliases;
    } else if (selection.kind === Kind.FRAGMENT_SPREAD) {
      const fragName = selection.name.value;
      if (visitedFragments.has(fragName)) continue;
      const fragment = fragments.get(fragName);
      if (!fragment) continue;
      const nextVisited = new Set(visitedFragments);
      nextVisited.add(fragName);
      const child = measureSelectionSet(
        fragment.selectionSet,
        fragments,
        currentDepth,
        nextVisited
      );
      maxDepth = Math.max(maxDepth, child.maxDepth);
      complexity += child.complexity;
      aliases += child.aliases;
    }
  }

  return { maxDepth, complexity, aliases };
}

/**
 * GraphQL validation rule ensuring only read-only query operations are allowed.
 */
export function createReadOnlyOperationRule() {
  return function readOnlyOperationRule(context) {
    return {
      OperationDefinition(node) {
        if (node.operation !== 'query') {
          context.reportError(
            new GraphQLError(
              `GraphQL ${node.operation} operations are disabled; only read-only queries are supported`,
              {
                nodes: [node],
                extensions: { code: 'GRAPHQL_VALIDATION_FAILED' },
              }
            )
          );
        }
      },
    };
  };
}

/**
 * GraphQL validation rule enforcing maximum query depth to prevent deeply nested DoS queries.
 */
export function createDepthLimitRule(maxDepth = MAX_GRAPHQL_DEPTH) {
  return function depthLimitRule(context) {
    const fragments = collectFragments(context.getDocument());
    return {
      OperationDefinition(node) {
        const { maxDepth: measuredDepth } = measureSelectionSet(
          node.selectionSet,
          fragments,
          0,
          new Set()
        );
        if (measuredDepth > maxDepth) {
          context.reportError(
            new GraphQLError(
              `GraphQL query depth (${measuredDepth}) exceeds maximum allowed depth of ${maxDepth}`,
              {
                nodes: [node],
                extensions: { code: 'GRAPHQL_VALIDATION_FAILED' },
              }
            )
          );
        }
      },
    };
  };
}

/**
 * GraphQL validation rule enforcing maximum field complexity and alias count.
 */
export function createComplexityLimitRule(
  maxComplexity = MAX_GRAPHQL_COMPLEXITY,
  maxAliases = MAX_GRAPHQL_ALIASES
) {
  return function complexityLimitRule(context) {
    const fragments = collectFragments(context.getDocument());
    return {
      OperationDefinition(node) {
        const { complexity, aliases } = measureSelectionSet(
          node.selectionSet,
          fragments,
          0,
          new Set()
        );
        if (aliases > maxAliases) {
          context.reportError(
            new GraphQLError(
              `GraphQL query alias count (${aliases}) exceeds maximum allowed aliases of ${maxAliases}`,
              {
                nodes: [node],
                extensions: { code: 'GRAPHQL_VALIDATION_FAILED' },
              }
            )
          );
        }
        if (complexity > maxComplexity) {
          context.reportError(
            new GraphQLError(
              `GraphQL query complexity (${complexity}) exceeds maximum allowed complexity of ${maxComplexity}`,
              {
                nodes: [node],
                extensions: { code: 'GRAPHQL_VALIDATION_FAILED' },
              }
            )
          );
        }
      },
    };
  };
}
