import type { Request, Response } from "express";

import { getRequestMetadata } from "../../../utils/request-metadata";
import { eventsService } from "../services/events.service";

export const eventsController = {
  async listPublicEvents(request: Request, response: Response) {
    const result = await eventsService.listPublicEvents(request.query);
    response.status(200).json(result);
  },

  async getPublicEvent(request: Request, response: Response) {
    const event = await eventsService.getPublicEvent(String(request.params.eventLookupKey));
    response.status(200).json({ event });
  },

  async listManageEvents(request: Request, response: Response) {
    const result = await eventsService.listManageEvents(request.auth!.user, request.query);
    response.status(200).json(result);
  },

  async getManageEvent(request: Request, response: Response) {
    const event = await eventsService.getManageEvent(
      request.auth!.user,
      String(request.params.eventLookupKey),
    );
    response.status(200).json({ event });
  },

  async getEventWork(request: Request, response: Response) {
    response.status(200).json(await eventsService.getEventWork(request.auth!.user, String(request.params.eventLookupKey)));
  },

  async createEvent(request: Request, response: Response) {
    const event = await eventsService.createEvent(
      request.auth!.user,
      request.body,
      getRequestMetadata(request),
    );

    response.status(201).json({ event });
  },

  async updateEvent(request: Request, response: Response) {
    const event = await eventsService.updateEvent(
      request.auth!.user,
      String(request.params.eventLookupKey),
      request.body,
      getRequestMetadata(request),
    );

    response.status(200).json({ event });
  },

  async assignEventTeamMember(request: Request, response: Response) {
    const event = await eventsService.assignEventTeamMember(
      request.auth!.user,
      String(request.params.eventLookupKey),
      request.body,
      getRequestMetadata(request),
    );

    response.status(200).json({ event });
  },

  async revokeEventTeamMember(request: Request, response: Response) {
    const event = await eventsService.revokeEventTeamMember(
      request.auth!.user,
      String(request.params.eventLookupKey),
      String(request.params.teamMemberId),
      getRequestMetadata(request),
    );

    response.status(200).json({ event });
  },
};
