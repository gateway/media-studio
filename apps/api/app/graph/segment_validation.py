from .schemas import GraphError


def _invalid_object(item, max_chars):
    return not isinstance(item, str) or not item.strip() or len(item) > max_chars


def _object_error(objects, schema):
    if objects is None:
        return None
    if not isinstance(objects, list) or not schema.min <= len(objects) <= schema.max:
        return "Use 1–6 object descriptions, or remove the list."
    if any(_invalid_object(item, schema.max_chars) for item in objects):
        return "Complete every object description using 1–200 characters."
    return None


def _placement_error(node, schema):
    allowed = {item.get("value") if isinstance(item, dict) else item for item in schema.options}
    if node.fields.get("placement", schema.default) not in allowed:
        return "Choose original position or centered cutouts."
    return None


def _target_error(objects, schema, marked):
    error = _object_error(objects, schema)
    if error:
        return error
    if not objects and not marked:
        return "Name the objects to cut out, connect a marked copy, or do both."
    return None


def validate_segment_settings(node, definition, incoming, errors):
    if definition.source.get("model_key") != "nano-banana-3-segment":
        return
    fields = {field.id: field for field in definition.fields}
    issues = {"objects": _target_error(node.fields.get("objects"), fields["objects"], incoming[(node.id, "marked_image")]),
              "placement": _placement_error(node, fields["placement"])}
    for field_id, message in issues.items():
        if message:
            errors.append(GraphError(code="invalid_segment_settings", message=message, node_id=node.id, field_id=field_id))
