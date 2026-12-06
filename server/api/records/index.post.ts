import { getAuthUser } from "../../auth/requireUser";
import { query } from "../../db/query";
import { withTransaction } from "../../db/transaction";
import { addRecordToProgress, lockProgress, readProgress } from "../../utils/progress";
import { parseClientId, parseCreatedAt } from "../../utils/records";

export default defineEventHandler(async (event) => {
  const user = await getAuthUser(event);
  const body = await readBody(event);

  // Validate required fields
  if (!body.person_id || !body.pain_type_id || !body.pain_level) {
    throw createError({
      statusCode: 400,
      statusMessage:
        "Missing required fields: person_id, pain_type_id, pain_level",
    });
  }

  // Validate pain_level range
  if (body.pain_level < 1 || body.pain_level > 10) {
    throw createError({
      statusCode: 400,
      statusMessage: "pain_level must be between 1 and 10",
    });
  }

  // When the pain happened; defaults to now (a late entry may send a past date)
  const createdAt = parseCreatedAt(body.created_at);
  const clientId = parseClientId(body.client_id);

  // Verify that person_id belongs to the user
  const personCheck = await query(
    "SELECT id FROM people WHERE id = $1 AND user_id = $2",
    [body.person_id, user.id]
  );

  if (personCheck.rows.length === 0) {
    throw createError({
      statusCode: 404,
      statusMessage: "Person not found or does not belong to user",
    });
  }

  // Verify that pain_type_id belongs to the user
  const painTypeCheck = await query(
    "SELECT id FROM pain_types WHERE id = $1 AND user_id = $2",
    [body.pain_type_id, user.id]
  );

  if (painTypeCheck.rows.length === 0) {
    throw createError({
      statusCode: 404,
      statusMessage: "Pain type not found or does not belong to user",
    });
  }

  // The record and its points are saved together or not at all. Progress is
  // locked first, so an account without any yet starts from its older records.
  const { record, progress } = await withTransaction(async (client) => {
    await lockProgress(client, user.id);

    // A repeat of a record already saved: answer with it and count nothing.
    // The progress lock above keeps parallel retries one after the other.
    if (clientId) {
      const existing = await client.query(
        `SELECT id, person_id, pain_type_id, pain_level, notes, created_at
         FROM records WHERE user_id = $1 AND client_id = $2`,
        [user.id, clientId]
      );
      if (existing.rows[0]) {
        return {
          record: existing.rows[0],
          progress: await readProgress(client, user.id),
        };
      }
    }

    const result = await client.query(
      `
      INSERT INTO records (user_id, person_id, pain_type_id, pain_level, notes, created_at, client_id)
      VALUES ($1, $2, $3, $4, $5, COALESCE($6::timestamptz, NOW()), $7)
      RETURNING id, person_id, pain_type_id, pain_level, notes, created_at
    `,
      [
        user.id,
        body.person_id,
        body.pain_type_id,
        body.pain_level,
        body.notes || null,
        createdAt,
        clientId,
      ]
    );

    return {
      record: result.rows[0],
      progress: await addRecordToProgress(client, user.id),
    };
  });

  return { record, progress };
});
