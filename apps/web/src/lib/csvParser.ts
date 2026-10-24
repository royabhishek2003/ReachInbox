import Papa from "papaparse";

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

export interface ParseResult {
  validEmails: string[];
  invalidCount: number;
  duplicateCount: number;
  totalParsed: number;
  errors: string[];
}

/**
 * Validates a single email string.
 */
export function isValidEmail(email: string): boolean {
  return EMAIL_REGEX.test(email.trim());
}

/**
 * Parses a CSV or TXT file from File object.
 */
export async function parseRecipientFile(file: File): Promise<ParseResult> {
  // Enforce size limit (max 5MB)
  if (file.size > 5 * 1024 * 1024) {
    throw new Error("File size exceeds 5MB limit.");
  }

  const extension = file.name.split(".").pop()?.toLowerCase();
  const text = await file.text();

  if (!text.trim()) {
    return {
      validEmails: [],
      invalidCount: 0,
      duplicateCount: 0,
      totalParsed: 0,
      errors: ["File is empty."],
    };
  }

  const rawExtracted: string[] = [];
  const errors: string[] = [];

  if (extension === "csv") {
    // Parse CSV with PapaParse
    const parsed = Papa.parse<Record<string, string> | string[]>(text, {
      header: true,
      skipEmptyLines: "greedy",
    });

    if (parsed.errors && parsed.errors.length > 0) {
      for (const err of parsed.errors.slice(0, 3)) {
        errors.push(`Row ${err.row}: ${err.message}`);
      }
    }

    if (parsed.meta.fields && parsed.meta.fields.length > 0) {
      // Find the best matching email column header (e.g. "email", "e-mail", "recipient", "mail")
      const fields = parsed.meta.fields;
      const emailField = fields.find((f) => {
        const lower = f.trim().toLowerCase();
        return lower === "email" || lower === "e-mail" || lower === "email address" || lower === "recipient";
      });

      if (emailField) {
        // Extract strictly from the email column
        for (const row of parsed.data as Array<Record<string, string>>) {
          const val = row[emailField];
          if (val && typeof val === "string" && val.trim()) {
            rawExtracted.push(val.trim());
          }
        }
      } else {
        // No explicit email header: check first column or scan fields
        for (const row of parsed.data as Array<Record<string, string>>) {
          for (const key of Object.keys(row)) {
            const val = row[key];
            if (val && typeof val === "string" && isValidEmail(val)) {
              rawExtracted.push(val.trim());
              break;
            }
          }
        }
      }
    } else {
      // Headerless CSV: split by cells and find emails
      for (const row of parsed.data as string[][]) {
        if (Array.isArray(row)) {
          for (const cell of row) {
            if (cell && typeof cell === "string" && cell.trim()) {
              rawExtracted.push(cell.trim());
            }
          }
        }
      }
    }
  } else {
    // Plain text file: split by commas, newlines, semicolons, whitespace
    const tokens = text.split(/[\r\n,;\s]+/);
    for (const token of tokens) {
      const trimmed = token.trim();
      if (trimmed) {
        rawExtracted.push(trimmed);
      }
    }
  }

  // Validate and deduplicate
  const seen = new Set<string>();
  const validEmails: string[] = [];
  let invalidCount = 0;
  let duplicateCount = 0;

  for (const raw of rawExtracted) {
    const cleaned = raw.toLowerCase().trim();
    if (isValidEmail(cleaned)) {
      if (seen.has(cleaned)) {
        duplicateCount++;
      } else {
        seen.add(cleaned);
        validEmails.push(cleaned);
      }
    } else {
      invalidCount++;
    }
  }

  return {
    validEmails,
    invalidCount,
    duplicateCount,
    totalParsed: rawExtracted.length,
    errors,
  };
}
