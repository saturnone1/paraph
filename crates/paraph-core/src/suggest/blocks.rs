use loro::{LoroList, ToJson};
use serde_json::{json, Map as JsonMap};

use super::*;
use crate::schema::{
    block_suggestion, export_node_to_pm_value, insert_pm_node, node_attrs, node_children, BlockOp,
    SourceGroup, ViewProjection, SUGGESTION_BLOCK_KEY,
};

fn invalid(message: &str) -> CoreError {
    CoreError::InvalidInput(message.to_owned())
}

fn child_blocks(list: &LoroList, range: Range<usize>) -> Result<Vec<LoroMap>, CoreError> {
    if range.start >= range.end || range.end > list.len() {
        return Err(invalid("expected a non-empty range of sibling blocks"));
    }
    range
        .map(|idx| match list.get(idx) {
            Some(ValueOrContainer::Container(Container::Map(node)))
                if !matches!(
                    read_node_name(&node)?.as_str(),
                    "hardBreak" | "image" | "footnoteReference"
                ) =>
            {
                Ok(node)
            }
            _ => Err(invalid("range must contain only blocks")),
        })
        .collect()
}

/// Finds a block list that the actor may restructure. Inside the actor's own open insertion,
/// blocks change directly, so the enclosing suggestion comes with the list.
fn sibling_list(
    doc: &LoroDoc,
    id: &ContainerID,
    actor: &VerifiedActor,
) -> Result<(LoroList, Option<String>), CoreError> {
    match collect_reachable_containers(doc).get(id) {
        Some(ContainerRole::NodeChildrenList {
            owner_node_name,
            insertion,
        }) if !is_textblock_node_name(owner_node_name) && !has_pending_source(doc, id) => {
            match insertion {
                Some(scope) if scope.author_id != actor.actor_key => Err(invalid(PENDING_BLOCK)),
                scope => Ok((
                    doc.get_list(id.clone()),
                    scope.as_ref().map(|scope| scope.id.clone()),
                )),
            }
        }
        _ => Err(invalid(PENDING_BLOCK)),
    }
}

fn block_position(node: &LoroMap, id: &ContainerID) -> Option<(LoroList, usize)> {
    let children = node_children(node)?;
    for i in 0..children.len() {
        if let Some(ValueOrContainer::Container(Container::Map(child))) = children.get(i) {
            if &child.id() == id {
                return Some((children, i));
            }
            if let Some(position) = block_position(&child, id) {
                return Some(position);
            }
        }
    }
    None
}

fn node_to_pm(node: &LoroMap) -> Result<JsonValue, CoreError> {
    export_node_to_pm_value(node, ViewProjection::Full)?
        .ok_or_else(|| invalid("block could not be exported"))
}

fn pm_attrs(node: &mut JsonValue) -> &mut JsonMap<String, JsonValue> {
    node.as_object_mut()
        .expect("validated PM node")
        .entry("attrs")
        .or_insert_with(|| json!({}))
        .as_object_mut()
        .expect("validated PM attrs")
}

fn with_op(meta: &JsonValue, op: BlockOp) -> JsonValue {
    let mut value = meta.clone();
    value["op"] = op.as_str().into();
    value
}

fn is_pending_source(node: &LoroMap) -> bool {
    block_suggestion(node)
        .and_then(|meta| block_op(&meta))
        .is_some_and(|op| !op.is_insertion())
}

/// Collects the suggestions below a block, all of which must be the actor's own.
fn own_ids_below(
    node: &LoroMap,
    actor: &VerifiedActor,
    ids: &mut Vec<String>,
) -> Result<(), CoreError> {
    let add = |meta: &LoroValue, ids: &mut Vec<String>| {
        let id = extract_str_field(meta, "id").ok_or_else(|| invalid(PENDING_BLOCK))?;
        if extract_str_field(meta, "authorId") != Some(actor.actor_key.as_str())
            || extract_parent_id(meta).ok().flatten().is_some()
        {
            return Err(invalid(PENDING_BLOCK));
        }
        if !ids.iter().any(|known| known == id) {
            ids.push(id.to_owned());
        }
        Ok(())
    };
    let Some(children) = node_children(node) else {
        return Ok(());
    };
    for i in 0..children.len() {
        match children.get(i) {
            Some(ValueOrContainer::Container(Container::Text(text))) => {
                for attrs in char_attrs_snapshot(&text) {
                    for (key, meta) in &attrs {
                        if key.starts_with("suggestion") {
                            add(meta, ids)?;
                        }
                    }
                }
            }
            Some(ValueOrContainer::Container(Container::Map(child))) => {
                if let Some(meta) = block_suggestion(&child) {
                    add(&meta, ids)?;
                }
                own_ids_below(&child, actor, ids)?;
            }
            _ => {}
        }
    }
    Ok(())
}

/// Applies the suggestions in a copied block, which must all be the actor's own.
/// Returns false when the node is proposed for deletion.
fn apply_own_suggestions(
    node: &mut JsonValue,
    actor: &VerifiedActor,
    depth: usize,
) -> Result<bool, CoreError> {
    if depth > MAX_SCHEMA_DEPTH {
        return Err(crate::SchemaError::ExceedsMaxDepth {
            max_depth: MAX_SCHEMA_DEPTH,
        }
        .into());
    }
    let own = |meta: &JsonValue| {
        if meta["authorId"].as_str() == Some(actor.actor_key.as_str())
            && meta.get("parentId").is_none_or(JsonValue::is_null)
        {
            Ok(())
        } else {
            Err(invalid(PENDING_BLOCK))
        }
    };
    let kind = node
        .get("type")
        .and_then(JsonValue::as_str)
        .ok_or_else(|| invalid("PM node missing type"))?;
    if kind == "doc" {
        return Err(invalid("cannot insert a document inside another document"));
    }
    if kind == "text" {
        let Some(marks) = node.get_mut("marks") else {
            return Ok(true);
        };
        let marks = marks
            .as_array_mut()
            .ok_or_else(|| invalid("PM marks must be an array"))?;
        let is = |mark: &JsonValue, kind: &str| mark["type"].as_str() == Some(kind);
        let (proposals, mut content): (Vec<_>, Vec<_>) =
            std::mem::take(marks).into_iter().partition(|mark| {
                mark["type"]
                    .as_str()
                    .is_some_and(|kind| kind.starts_with("suggestion"))
            });
        for proposal in &proposals {
            let meta = &proposal["attrs"];
            own(meta)?;
            if is(proposal, "suggestionDelete") {
                return Ok(false);
            }
            if is(proposal, "suggestionFormat") {
                let mark = meta["markType"].as_str().unwrap_or_default();
                content.retain(|existing| !is(existing, mark));
                if meta["op"] == "add" {
                    let mut added = json!({ "type": mark });
                    if meta["markAttrs"].is_object() {
                        added["attrs"] = meta["markAttrs"].clone();
                    }
                    content.push(added);
                }
            }
        }
        *marks = content;
        return Ok(true);
    }
    match node.get("attrs") {
        None | Some(JsonValue::Object(_)) => {}
        Some(JsonValue::Null) => {
            node.as_object_mut().expect("typed PM node").remove("attrs");
        }
        _ => return Err(invalid("PM attrs must be an object")),
    }
    if let Some(attrs) = node.get_mut("attrs").and_then(JsonValue::as_object_mut) {
        if let Some(meta) = attrs
            .remove(SUGGESTION_BLOCK_KEY)
            .filter(|meta| !meta.is_null())
        {
            own(&meta)?;
            if !matches!(meta["op"].as_str(), Some("insert" | "split")) {
                return Ok(false);
            }
        }
    }
    if let Some(content) = node.get_mut("content") {
        let content = content
            .as_array_mut()
            .ok_or_else(|| invalid("PM content must be an array"))?;
        let mut kept = Vec::with_capacity(content.len());
        for mut child in std::mem::take(content) {
            if apply_own_suggestions(&mut child, actor, depth + 1)? {
                kept.push(child);
            }
        }
        *content = kept;
    }
    Ok(true)
}

fn tag_inserted_content(node: &mut JsonValue, meta: &JsonValue) {
    if node["type"] == "text" {
        node.as_object_mut()
            .expect("typed PM node")
            .entry("marks")
            .or_insert_with(|| json!([]))
            .as_array_mut()
            .expect("validated PM marks")
            .push(json!({"type": "suggestionInsert", "attrs": meta}));
        return;
    }
    if matches!(
        node["type"].as_str(),
        Some("hardBreak" | "image" | "footnoteReference")
    ) {
        pm_attrs(node).insert(
            SUGGESTION_BLOCK_KEY.to_owned(),
            with_op(meta, BlockOp::Insert),
        );
    }
    if let Some(content) = node.get_mut("content").and_then(JsonValue::as_array_mut) {
        for child in content {
            tag_inserted_content(child, meta);
        }
    }
}

/// Removes what a block may spell out or leave out without a difference, so that two blocks can be compared.
fn drop_defaults(node: &mut JsonValue) {
    let Some(node) = node.as_object_mut() else {
        return;
    };
    if let Some(attrs) = node.get_mut("attrs").and_then(JsonValue::as_object_mut) {
        attrs.retain(|_, value| !value.is_null());
    }
    let mut merged: Vec<JsonValue> = Vec::new();
    for mut child in node
        .get_mut("content")
        .and_then(JsonValue::as_array_mut)
        .map(std::mem::take)
        .unwrap_or_default()
    {
        drop_defaults(&mut child);
        // Text that carried a suggestion can still be stored in parts.
        if let (Some(previous), Some(text)) = (merged.last_mut(), child["text"].as_str()) {
            if previous.get("marks") == child.get("marks") {
                if let Some(start) = previous["text"].as_str() {
                    previous["text"] = format!("{start}{text}").into();
                    continue;
                }
            }
        }
        merged.push(child);
    }
    node.insert("content".to_owned(), merged.into());
    node.retain(|key, value| {
        !matches!(key.as_str(), "attrs" | "marks" | "content")
            || !(value.is_null()
                || value.as_object().is_some_and(JsonMap::is_empty)
                || value.as_array().is_some_and(Vec::is_empty))
    });
}

/// A block as it would read with the actor's own suggestions accepted.
fn accepted_pm(node: &LoroMap, actor: &VerifiedActor) -> Result<JsonValue, CoreError> {
    let mut value = node_to_pm(node)?;
    if let Some(attrs) = value.get_mut("attrs").and_then(JsonValue::as_object_mut) {
        attrs.remove(SUGGESTION_BLOCK_KEY);
    }
    apply_own_suggestions(&mut value, actor, 0)?;
    drop_defaults(&mut value);
    Ok(value)
}

struct BlockEdit {
    list_id: ContainerID,
    range: Range<usize>,
    source_op: BlockOp,
    inserted: Vec<(JsonValue, BlockOp)>,
}

struct AppliedEdit {
    id: String,
    /// Where the first inserted block is. Without one, where the edit happened.
    index: usize,
}

impl BlockEdit {
    fn apply(
        mut self,
        doc: &LoroDoc,
        actor: &VerifiedActor,
        sug_id: &str,
        now_ms: i64,
    ) -> Result<SuggestOpResult, CoreError> {
        validate_actor_can_suggest(actor)?;
        validate_sug_id(sug_id)?;
        validate_doc_schema(doc)?;
        if doc.is_detached() || doc_contains_suggestion_id(doc, sug_id) {
            return Err(invalid(
                "block suggestions require an attached document and an unused id",
            ));
        }
        let (list, _) = sibling_list(doc, &self.list_id, actor)?;
        if self.range.end > list.len() {
            return Err(invalid("block edit is outside the sibling list"));
        }
        let mut inserted = Vec::with_capacity(self.inserted.len());
        for (mut block, op) in std::mem::take(&mut self.inserted) {
            if block.get("type").and_then(JsonValue::as_str) == Some("text") {
                return Err(invalid("expected a block node"));
            }
            if apply_own_suggestions(&mut block, actor, 0)? {
                inserted.push((block, op));
            }
        }
        self.inserted = inserted;

        let scratch = doc.fork();
        configure_loro_styles(&scratch);
        self.apply_to(&scratch, actor, sug_id, now_ms)?;
        validate_doc_schema(&scratch)?;
        doc.commit();
        let previous = doc.oplog_vv();
        configure_loro_styles(doc);
        let applied = self.apply_to(doc, actor, sug_id, now_ms)?;
        doc.commit_with(CommitOptions::new().origin(SUGGEST_ORIGIN));
        Ok(SuggestOpResult {
            created_new: applied.id == sug_id,
            removed_empty_suggestion: !doc_contains_suggestion_id(doc, &applied.id),
            sug_id: applied.id,
            parent_id: None,
            block_index: Some(applied.index),
            update_bytes: doc.export(ExportMode::updates(&previous))?,
        })
    }

    fn apply_to(
        &self,
        doc: &LoroDoc,
        actor: &VerifiedActor,
        new_id: &str,
        now_ms: i64,
    ) -> Result<AppliedEdit, CoreError> {
        let (list, own_insertion) = sibling_list(doc, &self.list_id, actor)?;
        let sources = if self.range.is_empty() {
            Vec::new()
        } else {
            child_blocks(&list, self.range.clone())?
        };
        if let Some(id) = own_insertion {
            for node in &sources {
                own_ids_below(node, actor, &mut Vec::new())?;
                if !subtree_is_deletable_by(node, &actor.actor_key, 0) {
                    return Err(invalid(PENDING_BLOCK));
                }
            }
            if !sources.is_empty() {
                list.delete(self.range.start, sources.len())?;
            }
            let meta = make_suggestion_meta(&id, actor, now_ms, None).to_json_value();
            for (offset, (block, _)) in self.inserted.iter().enumerate() {
                let mut block = block.clone();
                tag_inserted_content(&mut block, &meta);
                insert_pm_node(&list, self.range.start + offset, &block)?;
            }
            return Ok(AppliedEdit {
                id,
                index: self.range.start,
            });
        }

        // Every block in the range is the actor's own proposal or has no foreign suggestion.
        let marker_at = |index: usize| match list.get(index) {
            Some(ValueOrContainer::Container(Container::Map(node))) => block_suggestion(&node),
            _ => None,
        };
        let id_at =
            |index: usize| extract_str_field(&marker_at(index)?, "id").map(ToOwned::to_owned);
        let check_own = |meta: &LoroValue| {
            if extract_str_field(meta, "authorId") == Some(actor.actor_key.as_str())
                && extract_parent_id(meta).ok().flatten().is_none()
            {
                Ok(())
            } else {
                Err(invalid(PENDING_BLOCK))
            }
        };
        let mut block_ids: Vec<String> = Vec::new();
        let mut inline_ids: Vec<String> = Vec::new();
        for (offset, node) in sources.iter().enumerate() {
            if let Some(meta) = marker_at(self.range.start + offset) {
                check_own(&meta)?;
                let id = id_at(self.range.start + offset).ok_or_else(|| invalid(PENDING_BLOCK))?;
                if !block_ids.contains(&id) {
                    block_ids.push(id);
                }
            }
            own_ids_below(node, actor, &mut inline_ids)?;
        }
        if self.range.is_empty() && self.range.start > 0 && self.range.start < list.len() {
            // A block between the parts of one proposal has to join it.
            if let Some(id) = id_at(self.range.start)
                .filter(|id| Some(id) == id_at(self.range.start - 1).as_ref())
            {
                check_own(&marker_at(self.range.start).expect("block has a suggestion"))?;
                block_ids.push(id);
            }
        }
        let outside = |id: &String| {
            (0..list.len()).any(|i| !self.range.contains(&i) && id_at(i).as_ref() == Some(id))
        };
        // Keep the id of a proposal that reaches outside the range. Two of them cannot be merged.
        let reaching: Vec<&String> = block_ids.iter().filter(|id| outside(id)).collect();
        if reaching.len() > 1 {
            return Err(invalid(SEVERAL_SUGGESTIONS));
        }
        let amends = !block_ids.is_empty();
        let id = reaching
            .first()
            .copied()
            .or(block_ids.first())
            .or(inline_ids.first())
            .map_or(new_id, String::as_str)
            .to_owned();
        let meta = make_suggestion_meta(&id, actor, now_ms, None).to_json_value();

        let mut start = self.range.start;
        while start > 0 && id_at(start - 1).as_ref() == Some(&id) {
            start -= 1;
        }
        let mut end = self.range.end;
        while end < list.len() && id_at(end).as_ref() == Some(&id) {
            end += 1;
        }
        let had_split = (start..end)
            .any(|i| marker_at(i).and_then(|meta| block_op(&meta)) == Some(BlockOp::Split));

        // Remove the actor's own blocks. Committed blocks stay and are proposed for deletion.
        let mut removed = 0;
        let mut new_sources = HashSet::new();
        for (offset, node) in sources.iter().enumerate().rev() {
            match block_suggestion(node).and_then(|meta| block_op(&meta)) {
                Some(op) if op.is_insertion() => {
                    if !subtree_is_deletable_by(node, &actor.actor_key, 0) {
                        return Err(invalid(PENDING_BLOCK));
                    }
                    list.delete(self.range.start + offset, 1)?;
                    removed += 1;
                }
                Some(_) => {}
                None => {
                    let mut ids = Vec::new();
                    own_ids_below(node, actor, &mut ids)?;
                    for id in ids {
                        withdraw_in_node(node, &id, actor, &mut false, 0)?;
                    }
                    new_sources.insert(node.id());
                }
            }
        }
        let index = self.range.end - removed;
        for (offset, (block, op)) in self.inserted.iter().enumerate() {
            let mut block = block.clone();
            tag_inserted_content(&mut block, &meta);
            let op = if *op == BlockOp::Split && amends && !had_split {
                BlockOp::Insert
            } else {
                *op
            };
            pm_attrs(&mut block).insert(SUGGESTION_BLOCK_KEY.to_owned(), with_op(&meta, op));
            insert_pm_node(&list, index + offset, &block)?;
        }
        let end = end - removed + self.inserted.len();

        // Each run of sources and the blocks that follow it form one replacement.
        let mut index = index;
        let mut blocks = if start < end {
            child_blocks(&list, start..end)?
        } else {
            Vec::new()
        };
        let is_insertion = |node: &LoroMap| {
            block_suggestion(node)
                .and_then(|meta| block_op(&meta))
                .is_some_and(BlockOp::is_insertion)
        };
        let mut group_end = blocks.len();
        while group_end > 0 {
            let inserted_at = blocks[..group_end]
                .iter()
                .rposition(|node| !is_insertion(node))
                .map_or(0, |i| i + 1);
            let group_start = blocks[..inserted_at]
                .iter()
                .rposition(is_insertion)
                .map_or(0, |i| i + 1);
            let sources = &blocks[group_start..inserted_at];
            let replacements = &blocks[inserted_at..group_end];
            if amends && !sources.is_empty() && sources.len() == replacements.len() {
                let mut unchanged = true;
                for (source, replacement) in sources.iter().zip(replacements) {
                    unchanged &= accepted_pm(source, actor)? == accepted_pm(replacement, actor)?;
                }
                if unchanged {
                    // The edits cancelled out, so nothing is left to review here.
                    for source in sources {
                        node_attrs(source)
                            .ok_or_else(|| invalid("source block has no attributes"))?
                            .delete(SUGGESTION_BLOCK_KEY)?;
                    }
                    list.delete(start + inserted_at, replacements.len())?;
                    if index >= start + inserted_at {
                        let offset = index - start - inserted_at;
                        index = if offset < replacements.len() {
                            start + group_start + offset
                        } else {
                            index - replacements.len()
                        };
                    }
                    blocks.truncate(group_start);
                    group_end = group_start;
                    continue;
                }
            }
            let group = (!sources.is_empty() && !replacements.is_empty())
                .then(|| SourceGroup::of(sources).map(SourceGroup::into_digest))
                .transpose()?;
            for (i, node) in sources.iter().enumerate() {
                self.mark_source(
                    node,
                    &meta,
                    group.as_deref(),
                    i == 0,
                    amends,
                    new_sources.contains(&node.id()),
                )?;
            }
            for node in replacements {
                let current = block_suggestion(node).expect("inserted block has a suggestion");
                if extract_str_field(&current, "sourceGroup") == group.as_deref() {
                    continue;
                }
                let mut marker = current.to_json_value();
                set_source_group(&mut marker, group.as_deref());
                node_attrs(node)
                    .expect("inserted block has attributes")
                    .insert(SUGGESTION_BLOCK_KEY, json_to_loro_value(&marker))?;
            }
            group_end = group_start;
        }
        Ok(AppliedEdit { id, index })
    }

    fn mark_source(
        &self,
        node: &LoroMap,
        meta: &JsonValue,
        group: Option<&str>,
        is_first: bool,
        amends: bool,
        is_new: bool,
    ) -> Result<(), CoreError> {
        let attrs = node_attrs(node)
            .ok_or_else(|| invalid("source block is missing its attributes container"))?;
        if !is_new {
            let current = block_suggestion(node).expect("pending source has a suggestion");
            if extract_str_field(&current, "sourceGroup") == group
                && extract_str_field(&current, "id") == meta["id"].as_str()
            {
                return Ok(());
            }
        }
        let op = if !is_new || amends || (self.source_op == BlockOp::Join && is_first) {
            BlockOp::Delete
        } else {
            self.source_op
        };
        let mut marker = with_op(meta, op);
        marker["sourceDigest"] = block_source_digest(node)?.into();
        set_source_group(&mut marker, group);
        if op == BlockOp::Attr {
            marker["previousType"] = read_node_name(node)?.into();
            let mut previous = attrs.get_deep_value().to_json_value();
            previous
                .as_object_mut()
                .expect("attributes are a map")
                .retain(|key, value| key != SUGGESTION_BLOCK_KEY && !value.is_null());
            marker["previousAttrs"] = previous;
        }
        attrs.insert(SUGGESTION_BLOCK_KEY, json_to_loro_value(&marker))?;
        Ok(())
    }
}

fn set_source_group(marker: &mut JsonValue, group: Option<&str>) {
    match group {
        Some(group) => marker["sourceGroup"] = group.into(),
        None => {
            marker
                .as_object_mut()
                .expect("suggestion metadata is a map")
                .remove("sourceGroup");
        }
    }
}

/// Proposes splitting a paragraph at a Unicode offset. Inline leaves count as one position.
pub fn build_suggest_split_paragraph(
    doc: &LoroDoc,
    block_id: &ContainerID,
    offset: usize,
    actor: &VerifiedActor,
    sug_id: &str,
    now_ms: i64,
) -> Result<SuggestOpResult, CoreError> {
    split_paragraph(doc, block_id, offset, false, actor, sug_id, now_ms)
}

/// Proposes splitting a paragraph at a UTF-16 offset. Inline leaves count as one position.
pub fn build_suggest_split_paragraph_utf16(
    doc: &LoroDoc,
    block_id: &ContainerID,
    offset: usize,
    actor: &VerifiedActor,
    sug_id: &str,
    now_ms: i64,
) -> Result<SuggestOpResult, CoreError> {
    split_paragraph(doc, block_id, offset, true, actor, sug_id, now_ms)
}

fn split_paragraph(
    doc: &LoroDoc,
    block_id: &ContainerID,
    offset: usize,
    utf16: bool,
    actor: &VerifiedActor,
    sug_id: &str,
    now_ms: i64,
) -> Result<SuggestOpResult, CoreError> {
    validate_doc_schema(doc)?;
    let (list, index) = block_position(&doc.get_map(ROOT_DOC_KEY), block_id)
        .ok_or_else(|| invalid("paragraph is not reachable"))?;
    let node = &child_blocks(&list, index..index + 1)?[0];
    if read_node_name(node)? != "paragraph" {
        return Err(invalid("split requires a paragraph"));
    }
    let block = node_to_pm(node)?;
    let mut left = Vec::new();
    let mut right = Vec::new();
    let mut remaining = offset;
    for child in block
        .get("content")
        .and_then(JsonValue::as_array)
        .into_iter()
        .flatten()
    {
        let text = child.get("text").and_then(JsonValue::as_str);
        let len = text.map_or(1, |text| {
            if utf16 {
                text.encode_utf16().count()
            } else {
                text.chars().count()
            }
        });
        if remaining == 0 {
            right.push(child.clone());
        } else if remaining >= len {
            left.push(child.clone());
            remaining -= len;
        } else if let Some(text) = text {
            let scalar = if utf16 {
                utf16_offset_to_unicode(text, remaining)?
            } else {
                remaining
            };
            let split_byte = text
                .char_indices()
                .nth(scalar)
                .expect("offset is in range")
                .0;
            let (prefix, suffix) = text.split_at(split_byte);
            let mut left_child = child.clone();
            let mut right_child = child.clone();
            left_child["text"] = prefix.into();
            right_child["text"] = suffix.into();
            left.push(left_child);
            right.push(right_child);
            remaining = 0;
        }
    }
    if remaining != 0 {
        return Err(invalid("split offset exceeds the paragraph length"));
    }
    let mut prefix = block.clone();
    prefix["content"] = left.into();
    let mut suffix = block;
    suffix["content"] = right.into();
    BlockEdit {
        list_id: list.id(),
        range: index..index + 1,
        source_op: BlockOp::Delete,
        inserted: vec![(prefix, BlockOp::Insert), (suffix, BlockOp::Split)],
    }
    .apply(doc, actor, sug_id, now_ms)
}

/// Proposes joining a text block with the next sibling. The first block supplies the resulting type.
pub fn build_suggest_join_blocks(
    doc: &LoroDoc,
    left_block_id: &ContainerID,
    actor: &VerifiedActor,
    sug_id: &str,
    now_ms: i64,
) -> Result<SuggestOpResult, CoreError> {
    validate_doc_schema(doc)?;
    let (list, index) = block_position(&doc.get_map(ROOT_DOC_KEY), left_block_id)
        .ok_or_else(|| invalid("left block is not reachable"))?;
    // Blocks already proposed for deletion do not separate the two that the author sees.
    let following = child_blocks(&list, index..list.len())?;
    let end = following
        .iter()
        .skip(1)
        .position(|block| !is_pending_source(block))
        .ok_or_else(|| invalid("join requires adjacent paragraphs or headings"))?
        + 1;
    let range = index..index + end + 1;
    let blocks = [&following[0], &following[end]];
    for block in blocks {
        if !matches!(read_node_name(block)?.as_str(), "paragraph" | "heading") {
            return Err(invalid("join requires adjacent paragraphs or headings"));
        }
    }
    let mut left = node_to_pm(blocks[0])?;
    let right = node_to_pm(blocks[1])?;
    let content = left
        .as_object_mut()
        .expect("exported PM node")
        .entry("content")
        .or_insert_with(|| json!([]));
    content.as_array_mut().expect("exported PM content").extend(
        right
            .get("content")
            .and_then(JsonValue::as_array)
            .into_iter()
            .flatten()
            .cloned(),
    );
    BlockEdit {
        list_id: list.id(),
        range,
        source_op: BlockOp::Join,
        inserted: vec![(left, BlockOp::Insert)],
    }
    .apply(doc, actor, sug_id, now_ms)
}

/// Marks a range of whole sibling blocks for deletion.
pub fn build_suggest_delete_multiblock(
    doc: &LoroDoc,
    parent_list_id: &ContainerID,
    range: Range<usize>,
    actor: &VerifiedActor,
    sug_id: &str,
    now_ms: i64,
) -> Result<SuggestOpResult, CoreError> {
    if range.start >= range.end {
        return Err(invalid("block deletion requires a non-empty range"));
    }
    BlockEdit {
        list_id: parent_list_id.clone(),
        range,
        source_op: BlockOp::Delete,
        inserted: Vec::new(),
    }
    .apply(doc, actor, sug_id, now_ms)
}

/// Proposes inserting ProseMirror blocks at a position in a block list.
pub fn build_suggest_insert_blocks(
    doc: &LoroDoc,
    parent_list_id: &ContainerID,
    index: usize,
    blocks: &[JsonValue],
    actor: &VerifiedActor,
    sug_id: &str,
    now_ms: i64,
) -> Result<SuggestOpResult, CoreError> {
    if blocks.is_empty() {
        return Err(invalid("provide at least one block to insert"));
    }
    BlockEdit {
        list_id: parent_list_id.clone(),
        range: index..index,
        source_op: BlockOp::Delete,
        inserted: blocks
            .iter()
            .cloned()
            .map(|block| (block, BlockOp::Insert))
            .collect(),
    }
    .apply(doc, actor, sug_id, now_ms)
}

/// Replaces a nonempty range of sibling blocks with one or more ProseMirror blocks.
#[allow(clippy::too_many_arguments)]
pub fn build_suggest_replace_blocks(
    doc: &LoroDoc,
    parent_list_id: &ContainerID,
    range: Range<usize>,
    blocks: &[JsonValue],
    is_formatting: bool,
    actor: &VerifiedActor,
    sug_id: &str,
    now_ms: i64,
) -> Result<SuggestOpResult, CoreError> {
    if range.is_empty() || blocks.is_empty() {
        return Err(invalid(
            "block replacement requires both source and replacement blocks",
        ));
    }
    BlockEdit {
        list_id: parent_list_id.clone(),
        range,
        source_op: if is_formatting {
            BlockOp::Attr
        } else {
            BlockOp::Delete
        },
        inserted: blocks
            .iter()
            .cloned()
            .map(|block| (block, BlockOp::Insert))
            .collect(),
    }
    .apply(doc, actor, sug_id, now_ms)
}

/// Proposes a heading or paragraph conversion, a list, or a blockquote around sibling blocks.
#[allow(clippy::too_many_arguments)]
pub fn build_suggest_block_attr(
    doc: &LoroDoc,
    parent_list_id: &ContainerID,
    range: Range<usize>,
    target_type: &str,
    attrs: &JsonMap<String, JsonValue>,
    actor: &VerifiedActor,
    sug_id: &str,
    now_ms: i64,
) -> Result<SuggestOpResult, CoreError> {
    validate_doc_schema(doc)?;
    let (list, _) = sibling_list(doc, parent_list_id, actor)?;
    let blocks = child_blocks(&list, range.clone())?
        .iter()
        .filter(|block| !is_pending_source(block))
        .map(node_to_pm)
        .collect::<Result<Vec<_>, _>>()?;
    let converted = match target_type {
        "paragraph" | "heading" => blocks
            .into_iter()
            .map(|mut block| {
                if !matches!(block["type"].as_str(), Some("paragraph" | "heading")) {
                    return Err(invalid(
                        "heading or paragraph conversion requires text blocks",
                    ));
                }
                block["type"] = target_type.into();
                block["attrs"] = JsonValue::Object(attrs.clone());
                Ok(block)
            })
            .collect::<Result<Vec<_>, _>>()?,
        "blockquote" => vec![json!({"type": target_type, "attrs": attrs, "content": blocks})],
        "bulletList" | "orderedList" | "taskList" => {
            let item_type = if target_type == "taskList" {
                "taskItem"
            } else {
                "listItem"
            };
            let items: Vec<_> = blocks
                .into_iter()
                .map(|block| json!({"type": item_type, "content": [block]}))
                .collect();
            vec![json!({"type": target_type, "attrs": attrs, "content": items})]
        }
        _ => return Err(invalid("unsupported block conversion target")),
    };
    BlockEdit {
        list_id: list.id(),
        range,
        source_op: BlockOp::Attr,
        inserted: converted
            .into_iter()
            .map(|block| (block, BlockOp::Insert))
            .collect(),
    }
    .apply(doc, actor, sug_id, now_ms)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        import_prosemirror_json, project_markdown, validate_suggest_update, MarkdownExportMode,
        Role,
    };

    #[test]
    fn cross_block_replacement_round_trips_through_suggest_validation() {
        let paragraph = |text: &str| {
            json!({
                "type": "paragraph", "content": [{"type": "text", "text": text}]
            })
        };
        let before = LoroDoc::new();
        let pm = json!({"type": "doc", "content": [
            paragraph("Alpha bravo."),
            paragraph("Charlie delta."),
            paragraph("Echo foxtrot."),
        ]});
        import_prosemirror_json(&before, &serde_json::to_vec(&pm).unwrap()).unwrap();
        let after = before.fork();
        let list = node_children(&after.get_map(ROOT_DOC_KEY)).unwrap();
        let actor = VerifiedActor {
            actor_key: "user:bob".to_owned(),
            display_name: "Bob".to_owned(),
            role: Role::Suggest,
        };
        build_suggest_replace_blocks(
            &after,
            &list.id(),
            0..2,
            &[paragraph("Alpha new one"), paragraph("new two delta.")],
            false,
            &actor,
            "replacement",
            1,
        )
        .unwrap();
        let update = after
            .export(ExportMode::updates(&before.oplog_vv()))
            .unwrap();
        let validated =
            validate_suggest_update(&before, &mut None, &update, &actor, 1_000_000).unwrap();
        assert_eq!(validated.touched_suggestion_ids, ["replacement"]);
        before.import(&update).unwrap();
        let baseline = project_markdown(&before, MarkdownExportMode::AcceptedBaseline)
            .unwrap()
            .markdown;
        assert_eq!(baseline, "Alpha bravo.\n\nCharlie delta.\n\nEcho foxtrot.");
        crate::accept_suggestion(&before, "replacement").unwrap();
        let accepted = project_markdown(&before, MarkdownExportMode::AcceptedBaseline)
            .unwrap()
            .markdown;
        assert_eq!(accepted, "Alpha new one\n\nnew two delta.\n\nEcho foxtrot.");
    }
}
