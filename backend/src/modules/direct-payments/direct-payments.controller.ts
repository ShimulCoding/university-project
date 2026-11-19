import type { Request, Response } from "express";

import { getRequestMetadata } from "../../utils/request-metadata";
import { expenseRoutesService } from "./services/expense-routes.service";
import { vendorsService } from "./services/vendors.service";

export const directPaymentsController = {
  async listVendors(request: Request, response: Response) {
    const eventVendors = await vendorsService.list(request.auth!.user, String(request.params.eventId));
    response.status(200).json({ eventVendors });
  },

  async proposeVendor(request: Request, response: Response) {
    const { eventVendor, created } = await vendorsService.propose(
      request.auth!.user,
      String(request.params.eventId),
      request.body,
      getRequestMetadata(request),
    );
    response.status(created ? 201 : 200).json({ eventVendor });
  },

  async checkVendor(request: Request, response: Response) {
    const eventVendor = await vendorsService.check(
      request.auth!.user,
      String(request.params.eventVendorId),
      request.body,
      getRequestMetadata(request),
    );
    response.status(200).json({ eventVendor });
  },

  async decideVendor(request: Request, response: Response) {
    const eventVendor = await vendorsService.decide(
      request.auth!.user,
      String(request.params.eventVendorId),
      request.body,
      getRequestMetadata(request),
    );
    response.status(200).json({ eventVendor });
  },

  async setRoute(request: Request, response: Response) {
    const expenseRequest = await expenseRoutesService.setRoute(
      request.auth!.user,
      String(request.params.expenseRequestId),
      request.body,
      getRequestMetadata(request),
    );
    response.status(200).json({ expenseRequest });
  },

  async addQuotation(request: Request, response: Response) {
    const quotation = await expenseRoutesService.addQuotation(
      request.auth!.user,
      String(request.params.expenseRequestId),
      request.body,
      request.file,
      getRequestMetadata(request),
    );
    response.status(201).json({ quotation });
  },

  async deleteQuotation(request: Request, response: Response) {
    await expenseRoutesService.deleteQuotation(request.auth!.user, String(request.params.quotationId), getRequestMetadata(request));
    response.status(200).json({ deleted: true });
  },
};
