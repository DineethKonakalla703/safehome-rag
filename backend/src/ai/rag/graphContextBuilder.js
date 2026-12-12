import Apartment from '../../models/Apartment.js';
import Block from '../../models/Block.js';
import Technician from '../../models/Technician.js';
import Ticket from '../../models/Ticket.js';
import { scopedFilter } from '../../middleware/auth.js';
import { knowledgeGraphPipeline } from '../graph/knowledgeGraphPipeline.js';
import { frameUntrustedText, redactForLlm } from '../security/piiRedactor.js';

export async function buildGraphContext(user, { ticketId, question } = {}) {
  const ticketFilter = scopedFilter(user, {
    residentField: 'residentId',
    blockField: 'blockId',
    technicianField: 'assignedTechnicianId',
  });
  const tickets = ticketId
    ? await Ticket.find({ ticketId, ...ticketFilter }).limit(1).lean()
    : await Ticket.find(ticketFilter).sort({ createdAt: -1 }).limit(5).lean();
  const blockIds = [...new Set(tickets.map((item) => item.blockId))];
  const apartmentIds = [...new Set(tickets.map((item) => item.apartmentId))];
  const technicianIds = [...new Set(tickets.map((item) => item.assignedTechnicianId).filter(Boolean))];

  const [blocks, apartments, technicians] = await Promise.all([
    Block.find({ blockId: { $in: blockIds } }).select('blockId name communityId').lean(),
    Apartment.find({ apartmentId: { $in: apartmentIds } }).select('apartmentId number floorNumber blockId status').lean(),
    Technician.find({ technicianId: { $in: technicianIds } }).select('technicianId name skill blockId availability').lean(),
  ]);

  let multiHopGraph = null;
  if (question) {
    try {
      multiHopGraph = await knowledgeGraphPipeline.queryGraphForContext(question, { maxDepth: 2 });
    } catch (err) {
      console.warn(`Experimental property-graph traversal note: ${err.message}`);
    }
  }

  return {
    tickets: tickets.map((item) =>
      redactForLlm({
        ticketId: item.ticketId,
        title: item.title,
        category: item.category,
        severity: item.severity,
        status: item.status,
        blockId: item.blockId,
        apartmentId: item.apartmentId,
        assignedTechnicianId: item.assignedTechnicianId,
        description: frameUntrustedText(String(item.description || '').slice(0, 500), `ticket:${item.ticketId}`),
      })
    ),
    blocks: redactForLlm(blocks),
    apartments: redactForLlm(apartments),
    technicians: redactForLlm(technicians),
    multiHopGraph: multiHopGraph?.hasGraphContext ? multiHopGraph : null,
    graphContextString: multiHopGraph?.contextString ? redactForLlm(multiHopGraph.contextString) : '',
  };
}
