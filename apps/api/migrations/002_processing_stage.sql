-- Live progress for the upload screen: which pipeline step a version is in, and how far along (0..1).
ALTER TABLE document_versions
  ADD COLUMN stage text,
  ADD COLUMN progress real;
