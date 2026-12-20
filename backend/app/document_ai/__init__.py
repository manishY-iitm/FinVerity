"""Document AI package: OCR, layout/tables, classification, extraction, validation, and parsers."""

from .bank_parser import BankParseOutput, parse_bank_statement
from .classification import ClassificationResult, DocumentType, classify_document
from .extraction import ExtractedField, StructuredInvoiceExtraction, extract_invoice_fields_with_provenance
from .invoice_parser import InvoiceParseOutput, parse_invoices
from .ocr import ExtractedTable, OcrExtraction, TextBlock, extract_text_and_pages, is_tesseract_available
from .validation import (
    DocumentValidationReport,
    ValidationIssue,
    detect_duplicate_document_hashes,
    detect_prompt_injection,
    isolate_untrusted_text,
    validate_invoice_extraction,
    validate_records_batch,
)

__all__ = [
    "BankParseOutput",
    "ClassificationResult",
    "DocumentType",
    "DocumentValidationReport",
    "ExtractedField",
    "ExtractedTable",
    "InvoiceParseOutput",
    "OcrExtraction",
    "StructuredInvoiceExtraction",
    "TextBlock",
    "ValidationIssue",
    "classify_document",
    "detect_duplicate_document_hashes",
    "detect_prompt_injection",
    "extract_invoice_fields_with_provenance",
    "extract_text_and_pages",
    "is_tesseract_available",
    "isolate_untrusted_text",
    "parse_bank_statement",
    "parse_invoices",
    "validate_invoice_extraction",
    "validate_records_batch",
]
