import type { Request, Response } from "express";

import { sendCsv } from "../../../utils/csv";
import { getRequestMetadata } from "../../../utils/request-metadata";
import { getFinancialRequestKey } from "../../../utils/financial-idempotency";
import { paymentsService } from "../services/payments.service";
import {
  createIncomeRecordSchema,
  incomeRecordIdParamSchema,
  submitPaymentProofSchema,
  voidIncomeRecordSchema,
} from "../validations/payments.validation";

export const paymentsController = {
  async submitPaymentProof(request: Request, response: Response) {
    const parsedRequest = submitPaymentProofSchema.parse({
      params: request.params,
      body: request.body,
    });

    const paymentProof = await paymentsService.submitPaymentProof(
      request.auth!.user,
      parsedRequest.params.registrationId,
      parsedRequest.body,
      request.files as Express.Multer.File[] | undefined,
      getRequestMetadata(request),
    );

    response.status(201).json({ paymentProof });
  },

  async exportEventLedger(request: Request, response: Response) {
    sendCsv(response, await paymentsService.exportEventLedger(
      request.auth!.user,
      String(request.params.eventId),
      getRequestMetadata(request),
    ));
  },

  async listVerificationQueue(request: Request, response: Response) {
    const result = await paymentsService.listVerificationQueue(request.auth!.user, request.query);
    response.status(200).json(result);
  },

  async decidePaymentProof(request: Request, response: Response) {
    const paymentProof = await paymentsService.decidePaymentProof(
      request.auth!.user,
      String(request.params.paymentProofId),
      request.body,
      getRequestMetadata(request),
    );

    response.status(200).json({ paymentProof });
  },

  async reopenPaymentProof(request: Request, response: Response) {
    const paymentProof = await paymentsService.reopenPaymentProof(
      request.auth!.user,
      String(request.params.paymentProofId),
      request.body,
      getRequestMetadata(request),
    );

    response.status(200).json({ paymentProof });
  },

  async createIncomeRecord(request: Request, response: Response) {
    const parsedRequest = createIncomeRecordSchema.parse({
      body: request.body,
    });

    const incomeRecord = await paymentsService.createIncomeRecord(
      request.auth!.user,
      parsedRequest.body,
      request.files as Express.Multer.File[] | undefined,
      getFinancialRequestKey(request),
      getRequestMetadata(request),
    );

    response.status(201).json({ incomeRecord });
  },

  async verifyIncomeRecord(request: Request, response: Response) {
    const parsedRequest = incomeRecordIdParamSchema.parse({
      params: request.params,
    });

    const incomeRecord = await paymentsService.verifyIncomeRecord(
      request.auth!.user,
      parsedRequest.params.incomeRecordId,
      getRequestMetadata(request),
    );

    response.status(200).json({ incomeRecord });
  },

  async voidIncomeRecord(request: Request, response: Response) {
    const parsedRequest = voidIncomeRecordSchema.parse({
      params: request.params,
      body: request.body,
    });

    const incomeRecord = await paymentsService.voidIncomeRecord(
      request.auth!.user,
      parsedRequest.params.incomeRecordId,
      parsedRequest.body,
      getRequestMetadata(request),
    );

    response.status(200).json({ incomeRecord });
  },

  async listIncomeRecords(request: Request, response: Response) {
    const result = await paymentsService.listIncomeRecords(
      request.auth!.user,
      request.query,
    );
    response.status(200).json(result);
  },

  async getIncomeRecordById(request: Request, response: Response) {
    const incomeRecord = await paymentsService.getIncomeRecordById(
      request.auth!.user,
      String(request.params.incomeRecordId),
    );

    response.status(200).json({ incomeRecord });
  },
};
