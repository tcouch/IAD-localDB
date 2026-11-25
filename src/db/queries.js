// The app's data API. Replaces the per-item JSON files and Fuse search
// indexes the routes used to fetch via utils/api.js.
import { query, search, dbInfo } from './client'

export const getCounts = async () => (await dbInfo()).counts

export const listAcademies = (q) => search('academies', q)
export const listPeople = (q, nationality) => search('people', q, { nationality })
export const listWorks = (q) => search('works', q)

export const getNationalities = async () =>
  (await query(`SELECT DISTINCT nationality FROM people WHERE nationality != '-' ORDER BY nationality`))
    .map((r) => r.nationality)

const getItem = (table) => async (id) => {
  const [row] = await query(`SELECT data FROM ${table} WHERE record_id = ?`, [id])
  if (!row) throw new Error(`${table} ${id} not found`)
  return JSON.parse(row.data)
}

export const getAcademy = getItem('academies')
export const getPerson = getItem('people')
export const getWork = getItem('works')
