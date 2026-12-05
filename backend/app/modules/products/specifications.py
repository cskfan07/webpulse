"""Fictional demonstration catalog specifications; not commercial claims."""
import json
from pathlib import Path
from .schemas import ProductSpecification

_DEMO_ATTRIBUTES = {
    'laptop': [('Display size', '14 inches'), ('Product type', 'Everyday laptop')],
    'headphones': [('Fit', 'Over-ear'), ('Connectivity', 'Wireless')],
    'monitor': [('Display size', '27 inches'), ('Use', 'Productivity')],
    'keyboard': [('Form factor', 'Compact'), ('Switch type', 'Mechanical')],
}

_DEMO_ATTRIBUTES.update({item["id"]: list(item["specifications"].items())
                         for item in json.loads(Path(__file__).with_name("expanded_catalog.json").read_text(encoding="utf-8"))["products"]})


def product_specifications(product_id: str) -> list[ProductSpecification]:
    return [ProductSpecification(label=label, value=value)
            for label, value in _DEMO_ATTRIBUTES.get(product_id, [])]
