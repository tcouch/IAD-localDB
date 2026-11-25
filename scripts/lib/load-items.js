// Record loading, ID normalisation and cross-reference enrichment.
// Extracted unchanged from the original scripts/build-data.js so the
// enriched records (and therefore the detail pages) stay identical.
import fs from 'fs';
import path from 'path';

// Helper function to read all JSON files from a directory
function readJsonFiles(dirPath) {
    const files = fs.readdirSync(dirPath);
    const jsonFiles = files.filter(file => file.endsWith('.json'));

    return jsonFiles.map(file => {
        const filePath = path.join(dirPath, file);
        const content = fs.readFileSync(filePath, 'utf8');
        return JSON.parse(content);
    });
}

// Helper function to extract the main item from JSON structure
function extractItem(jsonData) {
    const keys = Object.keys(jsonData);
    return jsonData[keys[0]]; // Get the first (and usually only) key
}

// Helper function to create searchable text
function createSearchText(item, type) {
    let text = '';

    switch (type) {
        case 'academy':
            text = `${item.Name || ''} ${item.AlternativeName || ''} ${item.Motto || ''} ${item.City?.CityItalianName || ''} ${item.City?.CityEnglishName || ''}`;
            break;
        case 'person':
            text = `${item.Surname || ''} ${item.Forename || ''} ${item.PersonalTitle || ''} ${item.Nationality?.Value || ''} ${item.Role || ''}`;
            break;
        case 'work':
            text = `${item.ShortTitle || ''} ${item.LongTitle || ''} ${item.Subjects || ''} ${item.Language || ''} ${item.City?.PublicationPlaceItalianName || ''}`;
            break;
    }

    return text.toLowerCase().trim();
}

// Helper function to normalize all ID property names for consistency
function normalizeIdProperties(item) {
    if (!item || typeof item !== 'object') return item;

    // Normalize RecordID -> RecordId
    if (item.RecordID && !item.RecordId) {
        item.RecordId = item.RecordID;
        delete item.RecordID;
    }

    // Normalize AcademyID -> AcademyId
    if (item.AcademyID && !item.AcademyId) {
        item.AcademyId = item.AcademyID;
        delete item.AcademyID;
    }

    // Normalize PersonID -> PersonId
    if (item.PersonID && !item.PersonId) {
        item.PersonId = item.PersonID;
        delete item.PersonID;
    }

    // Normalize WorkID -> WorkId
    if (item.WorkID && !item.WorkId) {
        item.WorkId = item.WorkID;
        delete item.WorkID;
    }

    // Normalize CityID -> CityId
    if (item.CityID && !item.CityId) {
        item.CityId = item.CityID;
        delete item.CityID;
    }

    // Normalize NationalityID -> NationalityId
    if (item.NationalityID && !item.NationalityId) {
        item.NationalityId = item.NationalityID;
        delete item.NationalityID;
    }

    // Normalize ImageID -> ImageId
    if (item.ImageID && !item.ImageId) {
        item.ImageId = item.ImageID;
        delete item.ImageID;
    }

    // Recursively normalize nested objects
    for (const key in item) {
        if (item[key] && typeof item[key] === 'object') {
            if (Array.isArray(item[key])) {
                item[key].forEach(normalizeIdProperties);
            } else {
                normalizeIdProperties(item[key]);
            }
        }
    }

    return item;
}

// dataDir: folder containing ItacAcademyItems/, ItacPersonItems/, ItacWorkItems/.
// Returns { academies, people, works } exactly as build-data.js wrote them
// to public/items/{academies,people,works}/*.json.
export function loadItems(dataDir) {
    // Process academies first
    console.log('Processing academies...');
    const academyFiles = readJsonFiles(path.join(dataDir, 'ItacAcademyItems'));
    const academies = academyFiles.map(file => {
        const item = extractItem(file);
        const normalizedItem = normalizeIdProperties(item);

        // Sort academy members alphabetically by name if they exist
        if (normalizedItem.ItacPersonItem) {
            const members = Array.isArray(normalizedItem.ItacPersonItem)
                ? normalizedItem.ItacPersonItem
                : [normalizedItem.ItacPersonItem];

            // Sort members alphabetically by Name field
            const sortedMembers = members.sort((a, b) => {
                const nameA = (a.Name || '').toLowerCase();
                const nameB = (b.Name || '').toLowerCase();
                return nameA.localeCompare(nameB);
            });

            // Update the academy with sorted members
            normalizedItem.ItacPersonItem = sortedMembers;
        }

        return {
            ...normalizedItem,
            searchText: createSearchText(normalizedItem, 'academy'),
            type: 'academy'
        };
    });

    // Create academies with member count for search index (keep member data for detail pages)
    const academiesWithCount = academies.map(academy => {
        const { Citation, Notes, ...academyData } = academy;
        return {
            ...academyData,
            memberCount: academy.ItacPersonItem ? (Array.isArray(academy.ItacPersonItem) ? academy.ItacPersonItem.length : 1) : 0
        };
    });

    // Process people and enrich with academy data
    console.log('Processing people...');
    const personFiles = readJsonFiles(path.join(dataDir, 'ItacPersonItems'));
    const people = personFiles.map(file => {
        const item = extractItem(file);
        const normalizedItem = normalizeIdProperties(item);

        // Initialize enriched person data
        const enrichedPerson = {
            ...normalizedItem,
            searchText: createSearchText(normalizedItem, 'person'),
            type: 'person',
            academyMemberships: [],
            relatedWorks: [],
            PersonPortraitImage: null,
            PersonEmblemImage: null,
            PersonEmblemDescription: null,
            Nickname: null,
            Motto: null
        };

        // Find this person in academy member lists and collect their data
        academies.forEach(academy => {
            if (academy.ItacPersonItem) {
                const members = Array.isArray(academy.ItacPersonItem)
                    ? academy.ItacPersonItem
                    : [academy.ItacPersonItem];

                const memberData = members.find(member => member.RecordId === item.RecordId);

                if (memberData) {
                    // Add academy membership
                    enrichedPerson.academyMemberships.push({
                        academyId: academy.AcademyId,
                        academyRecordId: academy.RecordId,
                        academyName: academy.Name,
                        academyCity: academy.City?.CityItalianName || academy.City?.CityEnglishName
                    });

                    // Collect portrait and emblem data (take the first one found)
                    if (memberData.PersonPortraitImage && !enrichedPerson.PersonPortraitImage) {
                        enrichedPerson.PersonPortraitImage = memberData.PersonPortraitImage;
                    }

                    if (memberData.PersonEmblemImage && !enrichedPerson.PersonEmblemImage) {
                        enrichedPerson.PersonEmblemImage = memberData.PersonEmblemImage;
                    }

                    if (memberData.PersonEmblemDescription && !enrichedPerson.PersonEmblemDescription) {
                        enrichedPerson.PersonEmblemDescription = memberData.PersonEmblemDescription;
                    }

                    if (memberData.Nickname && !enrichedPerson.Nickname) {
                        enrichedPerson.Nickname = memberData.Nickname;
                    }

                    if (memberData.Motto && !enrichedPerson.Motto) {
                        enrichedPerson.Motto = memberData.Motto;
                    }
                }
            }
        });

        return enrichedPerson;
    });

    // Process works
    console.log('Processing works...');
    const workFiles = readJsonFiles(path.join(dataDir, 'ItacWorkItems'));
    const works = workFiles.map(file => {
        const item = extractItem(file);
        const normalizedItem = normalizeIdProperties(item);
        return {
            ...normalizedItem,
            searchText: createSearchText(normalizedItem, 'work'),
            type: 'work'
        };
    });

    // Add related works to people
    console.log('Adding related works to people...');
    people.forEach(person => {
        const workRolesMap = new Map() // Track roles per work to combine duplicates

        works.forEach(work => {
            // Check if this person appears in any relationship field
            const relationshipFields = ['Censors', 'Dedicatees', 'Editors', 'Artists', 'Illustrators', 'Printers']

            relationshipFields.forEach(role => {
                const fieldData = work[role]
                if (!fieldData || !fieldData.ItacPersonItem) return

                const persons = Array.isArray(fieldData.ItacPersonItem)
                    ? fieldData.ItacPersonItem
                    : [fieldData.ItacPersonItem]

                const hasRelationship = persons.some(p => p.RecordId === person.RecordId)

                if (hasRelationship) {
                    // Convert plural role to singular
                    const singularRole = role.toLowerCase().replace(/s$/, '')

                    const workId = work.RecordId

                    if (workRolesMap.has(workId)) {
                        // Combine roles for the same work
                        const existing = workRolesMap.get(workId)
                        if (!existing.roles.includes(singularRole)) {
                            existing.roles.push(singularRole)
                        }
                    } else {
                        // First role for this work
                        workRolesMap.set(workId, {
                            id: work.RecordId,
                            title: work.ShortTitle || work.LongTitle || 'Untitled',
                            language: work.Language || '-',
                            publicationPlace: work.City?.PublicationPlaceItalianName || work.City?.PublicationPlaceEnglishName || '-',
                            roles: [singularRole]
                        })
                    }
                }
            })
        })

        // Convert map to array and join roles with commas
        person.relatedWorks = Array.from(workRolesMap.values()).map(work => ({
            ...work,
            role: work.roles.join(', ')
        }))
    })

    console.log('Related works added to people!')

    return { academies: academiesWithCount, people, works };
}
