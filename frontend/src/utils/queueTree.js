/**
 * Builds an ordered hierarchical list from flat RouterOS Queue Tree entries.
 *
 * Each Queue Tree item has a `name` (or `queue_name`) and a `parent` (or `parent_or_target`).
 * If an item's parent matches another Queue Tree item's name in the same list, it is nested
 * beneath that parent; otherwise it is treated as a root node (e.g., parent = "global" or an interface).
 *
 * @param {Array} items
 * @param {Object} opts
 * @param {(item) => string} opts.getName
 * @param {(item) => string} opts.getParent
 * @param {Set<string>} [opts.collapsedSet] - Set of collapsed node names (their descendants are hidden)
 * @param {string} [opts.search] - Optional search filter (keeps matching nodes + their ancestor chain visible)
 * @returns {Array<{ item: any, name: string, parent: string, depth: number, hasChildren: boolean, descendantCount: number, isParentNode: boolean }>}
 */
export function buildQueueHierarchy(items, { getName, getParent, collapsedSet = null, search = '' } = {}) {
  if (!Array.isArray(items) || items.length === 0) return []

  const byName = new Map()
  for (const item of items) {
    const name = String(getName(item) || '').trim()
    if (!name) continue
    byName.set(name, item)
  }

  // Build adjacency list: parentName -> child items[]
  const childrenMap = new Map()
  const roots = []

  for (const item of items) {
    const name = String(getName(item) || '').trim()
    if (!name) continue
    const parent = String(getParent(item) || '').trim()

    if (parent && parent !== name && byName.has(parent)) {
      if (!childrenMap.has(parent)) childrenMap.set(parent, [])
      childrenMap.get(parent).push(item)
    } else {
      roots.push(item)
    }
  }

  // Helper to count total descendants (with cycle guard)
  const countDescendants = (name, visited = new Set()) => {
    if (visited.has(name)) return 0
    visited.add(name)
    const kids = childrenMap.get(name) || []
    let total = kids.length
    for (const k of kids) {
      total += countDescendants(String(getName(k) || '').trim(), visited)
    }
    return total
  }

  // If searching, determine which nodes match directly OR have matching descendants
  const q = search.trim().toLowerCase()
  const visibleWhenSearching = new Set()

  if (q) {
    const checkMatch = (item, visited = new Set()) => {
      const name = String(getName(item) || '').trim()
      if (visited.has(name)) return false
      visited.add(name)

      const parent = String(getParent(item) || '').trim()
      const comment = String(item.comment || '').toLowerCase()
      const directMatch =
        name.toLowerCase().includes(q) ||
        parent.toLowerCase().includes(q) ||
        comment.includes(q)

      let childMatch = false
      const kids = childrenMap.get(name) || []
      for (const k of kids) {
        if (checkMatch(k, visited)) childMatch = true
      }

      if (directMatch || childMatch) {
        visibleWhenSearching.add(name)
        return true
      }
      return false
    }

    for (const r of roots) {
      checkMatch(r)
    }
  }

  // Track all nodes reachable from roots so collapsed or search-filtered descendants
  // are never mistakenly treated as isolated cycles and appended at root level.
  const reachableFromRoots = new Set()
  const markReachable = (item) => {
    const name = String(getName(item) || '').trim()
    if (!name || reachableFromRoots.has(name)) return
    reachableFromRoots.add(name)
    const kids = childrenMap.get(name) || []
    for (const k of kids) {
      markReachable(k)
    }
  }
  for (const r of roots) {
    markReachable(r)
  }

  // DFS flatten with depth & branch info
  const result = []
  const visited = new Set()

  const walk = (item, depth) => {
    const name = String(getName(item) || '').trim()
    if (!name || visited.has(name)) return
    if (q && !visibleWhenSearching.has(name)) return
    visited.add(name)

    const parent = String(getParent(item) || '').trim()
    const kids = childrenMap.get(name) || []
    const visibleKids = q
      ? kids.filter(k => visibleWhenSearching.has(String(getName(k) || '').trim()))
      : kids
    const hasChildren = kids.length > 0
    const descendantCount = hasChildren ? countDescendants(name) : 0

    result.push({
      item,
      name,
      parent,
      depth,
      hasChildren,
      descendantCount,
      isParentNode: hasChildren,
    })

    // When searching, always expand matching branches so user sees results immediately
    const isCollapsed = !q && collapsedSet && collapsedSet.has(name)
    if (!isCollapsed && visibleKids.length > 0) {
      for (const child of visibleKids) {
        walk(child, depth + 1)
      }
    }
  }

  for (const r of roots) {
    walk(r, 0)
  }

  // Safety net: append only nodes that are part of an isolated cycle (not reachable from any root)
  for (const item of items) {
    const name = String(getName(item) || '').trim()
    if (name && !reachableFromRoots.has(name) && !visited.has(name)) {
      visited.add(name)
      const parent = String(getParent(item) || '').trim()
      const comment = String(item.comment || '').toLowerCase()
      const matchesSearch =
        !q ||
        name.toLowerCase().includes(q) ||
        parent.toLowerCase().includes(q) ||
        comment.includes(q)
      if (matchesSearch) {
        result.push({
          item,
          name,
          parent,
          depth: 0,
          hasChildren: false,
          descendantCount: 0,
          isParentNode: false,
        })
      }
    }
  }

  return result
}

/**
 * Collect all descendant names of a given parent node (for quick branch select/unselect).
 */
export function getDescendantNames(items, parentName, { getName, getParent }) {
  const childrenMap = new Map()
  for (const item of items) {
    const name = String(getName(item) || '').trim()
    const parent = String(getParent(item) || '').trim()
    if (name && parent && parent !== name) {
      if (!childrenMap.has(parent)) childrenMap.set(parent, [])
      childrenMap.get(parent).push(name)
    }
  }

  const out = []
  const visited = new Set([parentName])
  const stack = [...(childrenMap.get(parentName) || [])]

  while (stack.length > 0) {
    const cur = stack.pop()
    if (visited.has(cur)) continue
    visited.add(cur)
    out.push(cur)
    const kids = childrenMap.get(cur) || []
    for (const k of kids) stack.push(k)
  }

  return out
}

/**
 * Detect whether a Queue Tree root name represents Download, Upload, or Other.
 */
export function detectTreeDirection(name = '') {
  const lower = String(name).toLowerCase()
  if (/(download|down|\bdl\b|\brx\b)/.test(lower)) return 'download'
  if (/(upload|up|\bul\b|\btx\b)/.test(lower)) return 'upload'
  return 'other'
}

/**
 * Group flattened hierarchy nodes (from buildQueueHierarchy) into root parent branches
 * (sorted Download -> Upload -> Other) plus standalone root items without children.
 */
export function groupQueueHierarchy(nodes) {
  const parentGroups = []
  const standaloneRows = []
  let currentGroup = null

  for (const node of nodes) {
    if (node.depth === 0) {
      if (node.hasChildren) {
        currentGroup = {
          root: node,
          children: [],
          direction: detectTreeDirection(node.name),
          originalIndex: parentGroups.length,
        }
        parentGroups.push(currentGroup)
      } else {
        currentGroup = null
        standaloneRows.push(node)
      }
    } else if (currentGroup) {
      currentGroup.children.push(node)
    } else {
      standaloneRows.push(node)
    }
  }

  const dirOrder = { download: 0, upload: 1, other: 2 }
  parentGroups.sort((a, b) => {
    const diff = dirOrder[a.direction] - dirOrder[b.direction]
    return diff !== 0 ? diff : a.originalIndex - b.originalIndex
  })

  return { parentGroups, standaloneRows }
}

